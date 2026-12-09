/// <reference types="vite/client" />

type EndpointStatus = "ready" | "unreachable" | "unauthorized" | "misconfigured";

type ProjectInfo = { name: string; root: string };

type AppConfig = {
  baseUrl: string;
  model: string;
  visionModel?: string;
  configured: boolean;
  status: EndpointStatus | "preview";
  statusDetail: string;
  project?: ProjectInfo | null;
};

/** What the main process actually attached to a question. */
type UsedContext = { screen: boolean; files: string[] };

type ChatResponse = {
  content: string;
  cancelled: boolean;
  routedVia?: string;
  used?: UsedContext;
};

interface Window {
  desktop?: {
    getConfig: () => Promise<AppConfig>;
    chooseProject: () => Promise<ProjectInfo | null>;
    clearProject: () => Promise<null>;
    chat: (
      requestId: string,
      messages: { role: "user" | "assistant"; content: string }[],
      context: { screen: boolean; project: boolean },
      onChunk: (chunk: string) => void,
      onContext?: (used: UsedContext) => void,
    ) => Promise<ChatResponse>;
    cancelChat: (requestId: string) => Promise<void>;
    voiceHealth: () => Promise<{ ready: boolean; engine?: string; voice?: string }>;
    synthesize: (text: string) => Promise<{ samples: ArrayBuffer; sampleRate: number }>;
  };
}
