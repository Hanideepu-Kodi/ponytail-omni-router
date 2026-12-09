import { useEffect, useRef, useState } from "react";
import type { AgentState, VoiceMode } from "../state/agentState";
import { stabilizeTranscript, type StabilizedTranscript } from "../transcript/stabilize";
import { shouldBargeIn } from "./bargeIn";
import { createVad, type VadHandle } from "./vad";

export type MicStatus = "inactive" | "starting" | "active" | "error";

type SttWorkerMessage =
  | { type: "ready" }
  | { type: "error"; message: string }
  | { type: "stage"; message: string }
  | { type: "progress"; progress: { progress?: number } }
  | { type: "partial" | "final"; text: string };

export type SttClientCallbacks = {
  getAgentState: () => AgentState;
  onListeningStart: () => void;
  onTranscribingStart: () => void;
  onFinalTranscript: (text: string) => void;
  onBargeIn: () => void;
  onIdle: () => void;
  onError: (message: string) => void;
};

const PARTIAL_DECODE_INTERVAL_MS = 800;

function mergeFrames(frames: Float32Array[]): Float32Array<ArrayBuffer> {
  const total = frames.reduce((sum, frame) => sum + frame.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const frame of frames) {
    merged.set(frame, offset);
    offset += frame.length;
  }
  return merged;
}

/**
 * Owns microphone capture, VAD, the STT worker, and the transcript it
 * produces. The caller (App.tsx) supplies the current AgentState and reacts
 * to lifecycle callbacks rather than this hook owning agentState itself,
 * since TTS/chat activity also feeds into that same state machine.
 */
export function useSttClient(callbacks: SttClientCallbacks) {
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const [micStatus, setMicStatus] = useState<MicStatus>("inactive");
  const [muted, setMuted] = useState(false);
  const [mode, setModeState] = useState<VoiceMode>("hands-free");
  const [transcript, setTranscript] = useState<StabilizedTranscript>({ stable: "", unstable: "" });
  const [micLevel, setMicLevel] = useState(0);

  const modeRef = useRef(mode);
  modeRef.current = mode;

  // Tracks whether the mic is open and unmuted via a ref, not React state —
  // callers like App's settle logic need the true-as-of-right-now value
  // inside the same synchronous callback that just changed it (e.g. stop()
  // calling onIdle()), before React has re-rendered with the new state.
  const micActiveRef = useRef(false);

  const streamRef = useRef<MediaStream | undefined>(undefined);
  const vadRef = useRef<VadHandle | undefined>(undefined);
  const workerRef = useRef<Worker | undefined>(undefined);
  const workerReadyRef = useRef(false);
  const waveformRef = useRef<{ audioContext: AudioContext; analyser: AnalyserNode; raf: number } | undefined>(undefined);

  const frameChunksRef = useRef<Float32Array[]>([]);
  const lastPartialRef = useRef("");
  const decodeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function setMode(next: VoiceMode) {
    modeRef.current = next;
    setModeState(next);
  }

  function getWorker() {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(new URL("../stt.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<SttWorkerMessage>) => {
      const data = event.data;
      if (data.type === "stage" || data.type === "progress") return;
      if (data.type === "ready") {
        workerReadyRef.current = true;
        return;
      }
      if (data.type === "error") {
        callbacksRef.current.onError(data.message);
        return;
      }
      if (data.type === "partial") {
        const stabilized = stabilizeTranscript(lastPartialRef.current, data.text);
        lastPartialRef.current = data.text;
        setTranscript(stabilized);
        return;
      }
      // final
      setTranscript({ stable: data.text, unstable: "" });
      if (data.text) callbacksRef.current.onFinalTranscript(data.text);
    };
    workerRef.current = worker;
    worker.postMessage({ type: "init" });
    return worker;
  }

  function requestPartialDecode() {
    if (decodeTimerRef.current) return;
    decodeTimerRef.current = setTimeout(() => {
      decodeTimerRef.current = undefined;
      if (!workerReadyRef.current || !frameChunksRef.current.length) return;
      const merged = mergeFrames(frameChunksRef.current);
      getWorker().postMessage({ type: "transcribe", audio: merged.buffer, final: false }, { transfer: [merged.buffer] });
    }, PARTIAL_DECODE_INTERVAL_MS);
  }

  function clearPartialDecodeTimer() {
    if (decodeTimerRef.current) {
      clearTimeout(decodeTimerRef.current);
      decodeTimerRef.current = undefined;
    }
  }

  function startWaveformLoop(stream: MediaStream) {
    const audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sumSquares = 0;
      for (const value of data) {
        const normalized = (value - 128) / 128;
        sumSquares += normalized * normalized;
      }
      setMicLevel(Math.sqrt(sumSquares / data.length));
      waveformRef.current = { audioContext, analyser, raf: requestAnimationFrame(tick) };
    };
    waveformRef.current = { audioContext, analyser, raf: requestAnimationFrame(tick) };
  }

  function stopWaveformLoop() {
    if (waveformRef.current) {
      cancelAnimationFrame(waveformRef.current.raf);
      void waveformRef.current.audioContext.close();
      waveformRef.current = undefined;
    }
    setMicLevel(0);
  }

  async function start() {
    if (streamRef.current) return;
    setMicStatus("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      streamRef.current = stream;
      getWorker();
      startWaveformLoop(stream);

      const vad = await createVad(stream, {
        onSpeechStart: () => undefined,
        onSpeechRealStart: () => {
          if (shouldBargeIn(callbacksRef.current.getAgentState(), modeRef.current, "speech-real-start")) {
            callbacksRef.current.onBargeIn();
          }
          clearPartialDecodeTimer();
          frameChunksRef.current = [];
          lastPartialRef.current = "";
          setTranscript({ stable: "", unstable: "" });
          callbacksRef.current.onTranscribingStart();
        },
        onFrame: (frame) => {
          frameChunksRef.current.push(frame);
          requestPartialDecode();
        },
        onSpeechEnd: (audio) => {
          clearPartialDecodeTimer();
          frameChunksRef.current = [];
          getWorker().postMessage({ type: "transcribe", audio: audio.buffer, final: true }, { transfer: [audio.buffer] });
        },
      });
      vad.start();
      vadRef.current = vad;
      setMicStatus("active");
      micActiveRef.current = true;
      callbacksRef.current.onListeningStart();
    } catch (error) {
      setMicStatus("error");
      micActiveRef.current = false;
      callbacksRef.current.onError(error instanceof Error ? error.message : "Microphone access failed.");
    }
  }

  async function stop() {
    clearPartialDecodeTimer();
    await vadRef.current?.destroy();
    vadRef.current = undefined;
    stopWaveformLoop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = undefined;
    frameChunksRef.current = [];
    lastPartialRef.current = "";
    micActiveRef.current = false;
    setMuted(false);
    setMicStatus("inactive");
    callbacksRef.current.onIdle();
  }

  function toggleMute() {
    const stream = streamRef.current;
    if (!stream) return;
    const nextMuted = !muted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    if (nextMuted) vadRef.current?.pause();
    else vadRef.current?.start();
    micActiveRef.current = !nextMuted;
    setMuted(nextMuted);
  }

  useEffect(() => {
    return () => {
      void vadRef.current?.destroy();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      stopWaveformLoop();
      workerRef.current?.terminate();
      clearPartialDecodeTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    micStatus,
    muted,
    mode,
    setMode,
    transcript,
    micLevel,
    start,
    stop,
    toggleMute,
    isMicActive: () => micActiveRef.current,
  };
}
