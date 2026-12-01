const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  getConfig: () => ipcRenderer.invoke("app:config"),
  chat: (prompt, onChunk) => {
    const listener = (_event, chunk) => {
      if (typeof chunk === "string") onChunk(chunk);
    };
    ipcRenderer.on("omniroute:chunk", listener);
    return ipcRenderer.invoke("omniroute:chat", prompt).finally(() => {
      ipcRenderer.removeListener("omniroute:chunk", listener);
    });
  },
});
