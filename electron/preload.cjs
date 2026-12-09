const { contextBridge, ipcRenderer } = require("electron");

// The renderer gets no file-system or write capability. It can only ask the
// main process to read context for a question and to pick a folder to read.
contextBridge.exposeInMainWorld("desktop", {
  getConfig: () => ipcRenderer.invoke("app:config"),
  chooseProject: () => ipcRenderer.invoke("project:choose"),
  clearProject: () => ipcRenderer.invoke("project:clear"),
  chat: (requestId, messages, context, onChunk, onContext) => {
    const chunkListener = (_event, payload) => {
      if (payload?.requestId === requestId && typeof payload.delta === "string") onChunk(payload.delta);
    };
    const contextListener = (_event, payload) => {
      if (payload?.requestId === requestId) onContext?.({ screen: Boolean(payload.screen), files: payload.files ?? [] });
    };
    ipcRenderer.on("llm:chunk", chunkListener);
    ipcRenderer.on("llm:context", contextListener);
    return ipcRenderer.invoke("llm:chat", { requestId, messages, context }).finally(() => {
      ipcRenderer.removeListener("llm:chunk", chunkListener);
      ipcRenderer.removeListener("llm:context", contextListener);
    });
  },
  cancelChat: (requestId) => ipcRenderer.invoke("llm:cancel", requestId),
  voiceHealth: () => ipcRenderer.invoke("voice:health"),
  synthesize: (text) => ipcRenderer.invoke("voice:synthesize", text),
});
