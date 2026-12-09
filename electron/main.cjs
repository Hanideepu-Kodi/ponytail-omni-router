const { app, BrowserWindow, dialog, ipcMain, session } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const dotenv = require("dotenv");
const { attachContext } = require("./contextMessage.cjs");
const { validateConversation } = require("./conversation.cjs");
const { systemPrompt } = require("./persona.cjs");
const { createProjectReader } = require("./projectReader.cjs");
const { captureScreen } = require("./screenCapture.cjs");
const { getEndpointPolicy, isAllowedMicPermission, isAllowedRendererUrl, parseEndpoint } = require("./security.cjs");
const { parseOpenAiSseLine } = require("./stream.cjs");
const { createVoiceClient, parseVoiceUrl } = require("./voice.cjs");

dotenv.config({ path: path.join(process.cwd(), ".env.local"), quiet: true });
dotenv.config({ path: path.join(process.cwd(), ".env"), quiet: true });

// Any OpenAI-compatible endpoint works (FreeLLMAPI, Ollama, a paid API).
// The OMNIROUTE_* names are still read so older .env files keep working.
const env = (name, legacy, fallback) => process.env[name] || process.env[legacy] || fallback;
const endpoint = parseEndpoint(env("LLM_BASE_URL", "OMNIROUTE_BASE_URL", "http://127.0.0.1:31415/v1"));
const baseUrl = endpoint.href;
const model = env("LLM_MODEL", "OMNIROUTE_MODEL", "auto");
// Used instead of LLM_MODEL whenever a screenshot is attached.
const visionModel = process.env.LLM_VISION_MODEL || model;
const voice = createVoiceClient(parseVoiceUrl(process.env.VOICE_SERVER_URL || "http://127.0.0.1:31480"));
const apiKey = env("LLM_API_KEY", "OMNIROUTE_API_KEY", "");
const endpointPolicy = getEndpointPolicy(endpoint, apiKey);
const rendererEntryUrl = app.isPackaged
  ? pathToFileURL(path.join(__dirname, "..", "dist", "index.html")).href
  : "http://127.0.0.1:5173/";
const maxResponseCharacters = 100_000;
const activeRequests = new Map();
// The project folder Ponytail may read. Chosen per session (or via
// PONYTAIL_PROJECT_DIR) and never saved: the app writes no files at all.
let project = process.env.PONYTAIL_PROJECT_DIR ? createProjectReader(process.env.PONYTAIL_PROJECT_DIR) : undefined;

function projectInfo() {
  return project ? { name: project.name, root: project.root } : null;
}

function assertTrustedSender(event) {
  if (!event.senderFrame || !isAllowedRendererUrl(event.senderFrame.url, rendererEntryUrl)) {
    throw new Error("Blocked IPC request from an untrusted page.");
  }
}

function authHeaders() {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

/** Pings GET /models so the UI can tell "router not running" from "bad key". */
async function checkEndpoint() {
  if (!endpointPolicy.configured) return { status: "misconfigured", detail: endpointPolicy.error };
  try {
    const response = await fetch(`${baseUrl}/models`, { headers: authHeaders(), signal: AbortSignal.timeout(4_000) });
    if (response.status === 401 || response.status === 403) {
      return { status: "unauthorized", detail: "The model router rejected LLM_API_KEY. Check .env.local." };
    }
    if (!response.ok) return { status: "unreachable", detail: `The model router answered HTTP ${response.status}.` };
    return { status: "ready", detail: "" };
  } catch {
    return { status: "unreachable", detail: `No model router is answering at ${baseUrl}. Start FreeLLMAPI, then retry.` };
  }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#fff8f4",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedRendererUrl(url, rendererEntryUrl)) event.preventDefault();
  });

  if (app.isPackaged) {
    window.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  } else {
    window.loadURL("http://127.0.0.1:5173");
  }
}

ipcMain.handle("app:config", async (event) => {
  assertTrustedSender(event);
  const health = await checkEndpoint();
  return {
    baseUrl,
    model,
    visionModel,
    configured: health.status === "ready",
    status: health.status,
    statusDetail: health.detail,
    project: projectInfo(),
  };
});

ipcMain.handle("project:choose", async (event) => {
  assertTrustedSender(event);
  const window = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(window, {
    title: "Choose a project folder for Ponytail to read",
    properties: ["openDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return projectInfo();
  project = createProjectReader(result.filePaths[0]);
  return projectInfo();
});

ipcMain.handle("project:clear", (event) => {
  assertTrustedSender(event);
  project = undefined;
  return null;
});

ipcMain.handle("voice:health", (event) => {
  assertTrustedSender(event);
  return voice.health();
});

ipcMain.handle("voice:synthesize", async (event, text) => {
  assertTrustedSender(event);
  const { samples, sampleRate } = await voice.synthesize(text);
  return { samples: samples.buffer, sampleRate };
});

ipcMain.handle("llm:cancel", (event, requestId) => {
  assertTrustedSender(event);
  activeRequests.get(requestId)?.abort();
});

ipcMain.handle("llm:chat", async (event, request) => {
  assertTrustedSender(event);
  const requestId = typeof request?.requestId === "string" ? request.requestId.slice(0, 64) : "";
  if (!requestId) throw new Error("Missing request id.");
  const messages = validateConversation(request?.messages);
  if (!endpointPolicy.configured) throw new Error(endpointPolicy.error);
  const wantsScreen = request?.context?.screen === true;
  const wantsProject = request?.context?.project === true && Boolean(project);

  const controller = new AbortController();
  activeRequests.set(requestId, controller);
  const send = (delta) => {
    if (!event.sender.isDestroyed()) event.sender.send("llm:chunk", { requestId, delta });
  };

  try {
    const used = { screen: false, files: [] };
    const question = messages[messages.length - 1].content;
    const [screenshot, projectContext] = await Promise.all([
      wantsScreen ? captureScreen().catch(() => null) : null,
      wantsProject ? project.buildContext(question).catch(() => null) : null,
    ]);
    if (screenshot) used.screen = true;
    if (projectContext) used.files = projectContext.files;
    const withContext = attachContext(messages, {
      projectText: projectContext?.text ?? "",
      imageDataUrl: screenshot?.dataUrl ?? "",
    });
    if (!event.sender.isDestroyed()) event.sender.send("llm:context", { requestId, ...used });

    let response;
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          model: screenshot ? visionModel : model,
          messages: [{ role: "system", content: systemPrompt }, ...withContext],
          temperature: 0.5,
          stream: true,
        }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
      });
    } catch (cause) {
      if (controller.signal.aborted) return { content: "", cancelled: true, used };
      throw new Error(`Could not reach the model router at ${baseUrl}. Is FreeLLMAPI running?`, { cause });
    }

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      const detail = payload?.error?.message || payload?.message || `HTTP ${response.status}`;
      throw new Error(`Model request failed: ${detail}`);
    }
    if (!response.body) throw new Error("The model router returned no response stream.");

    const routedVia = response.headers.get("x-routed-via") || "";
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let finished = false;

    const consumeLine = (line) => {
      const delta = parseOpenAiSseLine(line);
      if (delta === null) {
        finished = true;
        return;
      }
      if (!delta) return;
      content += delta;
      if (content.length > maxResponseCharacters) throw new Error("The model response is too long.");
      send(delta);
    };

    try {
      while (!finished) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";
        for (const line of lines) {
          consumeLine(line);
          if (finished) break;
        }
        if (done) break;
      }
      if (!finished && buffer) consumeLine(buffer);
    } catch (cause) {
      if (controller.signal.aborted) return { content, cancelled: true, routedVia, used };
      throw cause;
    } finally {
      reader.cancel().catch(() => {});
    }

    if (!content.trim()) throw new Error("The model returned an empty response.");
    return { content, cancelled: false, routedVia, used };
  } finally {
    activeRequests.delete(requestId);
  }
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, _requestingOrigin, details) => {
    const mediaTypes = details.mediaType && details.mediaType !== "unknown" ? [details.mediaType] : [];
    return isAllowedMicPermission(permission, mediaTypes, details.requestingUrl, details.isMainFrame, rendererEntryUrl);
  });
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const mediaTypes = "mediaTypes" in details ? (details.mediaTypes ?? []) : [];
    callback(isAllowedMicPermission(permission, mediaTypes, details.requestingUrl, details.isMainFrame, rendererEntryUrl));
  });
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  for (const controller of activeRequests.values()) controller.abort();
  if (process.platform !== "darwin") app.quit();
});
