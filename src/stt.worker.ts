const modelId = "onnx-community/whisper-tiny.en";
const modelRevision = "794207fec2761281fe63a23a94b7e9f53a4efbc1";

// Narrowed to just the call shape this file uses — the library's own
// pipeline() overload set is too complex for TS to check through a dynamic
// import without blowing up ("expression produces a union type too complex").
type Transcriber = (audio: Float32Array) => Promise<{ text: string } | { text: string }[]>;

let transcriber: Transcriber | undefined;
let operation = Promise.resolve();

type IncomingMessage =
  | { type: "init" }
  | { type: "transcribe"; audio: ArrayBuffer; final: boolean };

self.onmessage = (event: MessageEvent<IncomingMessage>) => {
  operation = operation.then(async () => {
    try {
      if (event.data.type === "init") {
        if (!transcriber) {
          self.postMessage({ type: "stage", message: "Starting runtime" });
          const { pipeline, env } = await import("@huggingface/transformers");
          if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;
          env.remotePathTemplate = `{model}/resolve/${modelRevision}/`;
          self.postMessage({ type: "stage", message: "Downloading model" });
          const loaded = await pipeline("automatic-speech-recognition", modelId, {
            dtype: "q8",
            device: "wasm",
            progress_callback: (progress) => self.postMessage({ type: "progress", progress }),
          });
          transcriber = loaded as unknown as Transcriber;
          self.postMessage({ type: "stage", message: "Transcription ready" });
        }
        self.postMessage({ type: "ready" });
        return;
      }

      if (!transcriber) throw new Error("Load local transcription before listening.");
      const samples = new Float32Array(event.data.audio);
      if (!samples.length) return;

      const result = await transcriber(samples);
      const text = Array.isArray(result) ? result[0]?.text : result.text;
      self.postMessage({ type: event.data.final ? "final" : "partial", text: (text ?? "").trim() });
    } catch (error) {
      self.postMessage({
        type: "error",
        message: error instanceof Error ? error.message : "Local transcription failed.",
      });
    }
  });
};
