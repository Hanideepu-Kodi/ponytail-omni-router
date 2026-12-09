import { useEffect, useRef, useState } from "react";
import { createPlaybackScheduler } from "../audio/playbackScheduler";
import { splitSpeechText, toSpeechText } from "../speech";
import type { ActivitySnapshot } from "../state/agentState";

export type VoiceStatus = "unloaded" | "loading" | "ready" | "error";

type TtsWorkerMessage =
  | { type: "ready" }
  | { type: "error"; message: string }
  | { type: "progress"; progress: { progress?: number } }
  | { type: "stage"; message: string }
  | { type: "audio"; samples: ArrayBuffer; sampleRate: number };

export type TtsClientCallbacks = {
  onSpeakingStart: () => void;
  onActivitySettle: (activity: ActivitySnapshot) => void;
  onVoiceErrorChange: (message: string) => void;
};

export function useTtsClient(callbacks: TtsClientCallbacks) {
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("unloaded");
  const [voiceProgress, setVoiceProgress] = useState(0);
  const [voiceDetail, setVoiceDetail] = useState("");

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const workerRef = useRef<Worker | undefined>(undefined);
  const schedulerRef = useRef<ReturnType<typeof createPlaybackScheduler> | undefined>(undefined);
  const voiceReadyRef = useRef(false);
  const pendingSpeechRef = useRef<string[]>([]);
  const pendingSynthesisRef = useRef(0);
  const pendingGenerationsRef = useRef<number[]>([]);
  const activeAudioRef = useRef(0);
  const generationRef = useRef(0);

  function getScheduler() {
    schedulerRef.current ??= createPlaybackScheduler();
    return schedulerRef.current;
  }

  function activitySnapshot(): ActivitySnapshot {
    return {
      pendingSpeechCount: pendingSpeechRef.current.length,
      pendingSynthesisCount: pendingSynthesisRef.current,
      activeAudioCount: activeAudioRef.current,
    };
  }

  function notifySettle() {
    callbacksRef.current.onActivitySettle(activitySnapshot());
  }

  function queueSpeech(text: string) {
    const speechText = toSpeechText(text);
    if (!speechText) return;
    if (!voiceReadyRef.current) {
      pendingSpeechRef.current.push(speechText);
      return;
    }
    pendingSynthesisRef.current += 1;
    pendingGenerationsRef.current.push(generationRef.current);
    getWorker().postMessage({ type: "synthesize", text: speechText });
  }

  function flushPendingSpeech() {
    const pending = pendingSpeechRef.current.splice(0);
    pending.forEach(queueSpeech);
  }

  function getWorker() {
    if (workerRef.current) return workerRef.current;

    const worker = new Worker(new URL("../tts.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = async (event: MessageEvent<TtsWorkerMessage>) => {
      const data = event.data;

      if (data.type === "stage") {
        setVoiceDetail(data.message);
        return;
      }
      if (data.type === "progress") {
        if (typeof data.progress.progress === "number") {
          setVoiceProgress(Math.round(data.progress.progress));
        }
        return;
      }
      if (data.type === "ready") {
        voiceReadyRef.current = true;
        setVoiceStatus("ready");
        setVoiceProgress(100);
        setVoiceDetail("");
        callbacksRef.current.onVoiceErrorChange("");
        flushPendingSpeech();
        notifySettle();
        return;
      }
      if (data.type === "error") {
        voiceReadyRef.current = false;
        pendingSynthesisRef.current = 0;
        pendingGenerationsRef.current = [];
        setVoiceStatus("error");
        callbacksRef.current.onVoiceErrorChange(data.message);
        return;
      }

      pendingSynthesisRef.current = Math.max(0, pendingSynthesisRef.current - 1);
      const resultGeneration = pendingGenerationsRef.current.shift();
      if (resultGeneration !== generationRef.current) {
        // Stale result from before stop() was called — discard it.
        notifySettle();
        return;
      }

      const values = new Float32Array(data.samples);
      activeAudioRef.current += 1;
      callbacksRef.current.onSpeakingStart();
      await getScheduler().enqueue(values, data.sampleRate, () => {
        activeAudioRef.current = Math.max(0, activeAudioRef.current - 1);
        notifySettle();
      });
    };
    workerRef.current = worker;
    return worker;
  }

  function loadVoice() {
    voiceReadyRef.current = false;
    setVoiceStatus("loading");
    setVoiceProgress(0);
    setVoiceDetail("");
    callbacksRef.current.onVoiceErrorChange("");
    getWorker().postMessage({ type: "init" });
  }

  function speak(text: string) {
    splitSpeechText(text).forEach(queueSpeech);
  }

  function stop() {
    generationRef.current += 1;
    pendingSpeechRef.current = [];
    pendingSynthesisRef.current = 0;
    activeAudioRef.current = 0;
    schedulerRef.current?.interrupt();
    notifySettle();
  }

  function resumeAudioContext() {
    getScheduler().resumeAudioContext();
  }

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      schedulerRef.current?.dispose();
      workerRef.current = undefined;
      schedulerRef.current = undefined;
      voiceReadyRef.current = false;
    };
  }, []);

  return {
    voiceStatus,
    voiceProgress,
    voiceDetail,
    loadVoice,
    speak,
    queueSpeech,
    stop,
    resumeAudioContext,
    getActivity: activitySnapshot,
  };
}
