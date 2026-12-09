import { MicVAD } from "@ricky0123/vad-web";

export type VadCallbacks = {
  onSpeechStart: () => void;
  /** Fires once speech has been sustained long enough not to be a misfire — see bargeIn.ts. */
  onSpeechRealStart: () => void;
  onSpeechEnd: (audio: Float32Array) => void;
  /** Each processed frame, already resampled to 16kHz by the VAD model — used to accumulate a rolling buffer for partial transcripts. */
  onFrame: (frame: Float32Array) => void;
};

export type VadHandle = {
  start: () => void;
  pause: () => void;
  destroy: () => Promise<void>;
};

/**
 * Thin wrapper around @ricky0123/vad-web's MicVAD so the rest of the app
 * never imports the library directly. The caller owns the MediaStream
 * (acquired with its own getUserMedia constraints) — VAD only consumes it,
 * it never stops the hardware track itself, so muting/pausing stays cheap.
 */
export async function createVad(stream: MediaStream, callbacks: VadCallbacks): Promise<VadHandle> {
  const vad = await MicVAD.new({
    baseAssetPath: "/vad/",
    onnxWASMBasePath: "/vad/",
    model: "v5",
    startOnLoad: false,
    // Flush any in-progress utterance as a normal speech-end when paused/destroyed,
    // so push-to-talk's "release" (which calls destroy()) finalizes whatever was
    // captured so far instead of silently discarding it.
    submitUserSpeechOnPause: true,
    getStream: () => Promise.resolve(stream),
    pauseStream: async () => undefined,
    resumeStream: async () => stream,
    ortConfig: (ort) => {
      ort.env.logLevel = "error";
      ort.env.wasm.numThreads = 1;
    },
    onSpeechStart: callbacks.onSpeechStart,
    onSpeechRealStart: callbacks.onSpeechRealStart,
    onSpeechEnd: callbacks.onSpeechEnd,
    onFrameProcessed: (_probabilities, frame) => callbacks.onFrame(frame),
    onVADMisfire: () => undefined,
  });

  return {
    start: () => void vad.start(),
    pause: () => void vad.pause(),
    destroy: () => vad.destroy(),
  };
}
