import { useEffect, useRef, useState } from "react";
import { createPlaybackScheduler } from "../audio/playbackScheduler";
import type { Gesture } from "../reply/gestures";
import { splitSpeechText, toSpeechText } from "../speech";
import type { ActivitySnapshot } from "../state/agentState";

export type VoiceStatus = "unloaded" | "loading" | "ready" | "error";
/** "local" is the expressive voice server; "kokoro" is the in-browser fallback. */
export type VoiceEngine = "local" | "kokoro";

const LOCAL_VOICE_POLL_MS = 5_000;
/** After the voice server fails (e.g. another app is using the GPU), stay on the basic voice this long. */
const LOCAL_VOICE_COOLDOWN_MS = 60_000;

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
  /** Called when a sentence's audio starts playing (or at once for a gesture-only sentence). */
  onSentenceAudio?: (sentence: SentenceAudio) => void;
};

/** A sentence as it starts playing: its spoken text, cued gestures and audio length. */
export type SentenceAudio = { text: string; gestures: Gesture[]; durationMs: number };

type SpeechItem = { text: string; gestures: Gesture[] };

export function useTtsClient(callbacks: TtsClientCallbacks) {
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("unloaded");
  const [voiceProgress, setVoiceProgress] = useState(0);
  const [voiceDetail, setVoiceDetail] = useState("");
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>("kokoro");
  const localRef = useRef(false);
  const localChainRef = useRef<Promise<void>>(Promise.resolve());
  const pollRef = useRef<number | undefined>(undefined);
  const localFailedAtRef = useRef(-Infinity);

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const workerRef = useRef<Worker | undefined>(undefined);
  const schedulerRef = useRef<ReturnType<typeof createPlaybackScheduler> | undefined>(undefined);
  const voiceReadyRef = useRef(false);
  const pendingSpeechRef = useRef<SpeechItem[]>([]);
  const pendingSynthesisRef = useRef(0);
  const pendingGenerationsRef = useRef<{ generation: number; gestures: Gesture[]; text: string }[]>([]);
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

  function queueSpeech(text: string, gestures: Gesture[] = []) {
    const speechText = toSpeechText(text);
    if (!speechText) {
      // A sentence that was only a gesture cue still gets its pose.
      if (gestures.length) callbacksRef.current.onSentenceAudio?.({ text: "", gestures, durationMs: 0 });
      return;
    }
    if (!voiceReadyRef.current) {
      pendingSpeechRef.current.push({ text: speechText, gestures });
      return;
    }
    pendingSynthesisRef.current += 1;
    pendingGenerationsRef.current.push({ generation: generationRef.current, gestures, text: speechText });
    if (localRef.current) synthesizeLocally(speechText);
    else getWorker().postMessage({ type: "synthesize", text: speechText });
  }

  /** Requests run one at a time so sentences come back in order. */
  function synthesizeLocally(text: string) {
    localChainRef.current = localChainRef.current.then(async () => {
      if (!localRef.current) {
        // An earlier sentence already failed over; don't wait on the server again.
        getWorker().postMessage({ type: "synthesize", text });
        return;
      }
      try {
        const audio = await window.desktop!.synthesize(text);
        await playAudio(audio.samples, audio.sampleRate);
      } catch {
        // The voice server went away or is too slow: finish with Kokoro.
        localFailedAtRef.current = performance.now();
        useKokoro();
        getWorker().postMessage({ type: "synthesize", text });
      }
    });
  }

  function useLocal(detail: string) {
    localRef.current = true;
    voiceReadyRef.current = true;
    setVoiceEngine("local");
    setVoiceStatus("ready");
    setVoiceProgress(100);
    setVoiceDetail(detail);
    callbacksRef.current.onVoiceErrorChange("");
    stopPolling();
    flushPendingSpeech();
    notifySettle();
  }

  function useKokoro() {
    if (!localRef.current && workerRef.current) return;
    localRef.current = false;
    voiceReadyRef.current = false;
    setVoiceEngine("kokoro");
    setVoiceStatus("loading");
    setVoiceDetail("Local voice unavailable, using basic voice");
    getWorker().postMessage({ type: "init" });
    startPolling();
  }

  function stopPolling() {
    window.clearInterval(pollRef.current);
    pollRef.current = undefined;
  }

  function startPolling() {
    if (pollRef.current || !window.desktop) return;
    pollRef.current = window.setInterval(async () => {
      const busy = pendingSynthesisRef.current > 0 || activeAudioRef.current > 0;
      if (busy) return; // switch engines only between replies
      if (performance.now() - localFailedAtRef.current < LOCAL_VOICE_COOLDOWN_MS) return;
      const health = await window.desktop!.voiceHealth();
      if (health.ready) useLocal(describeVoice(health));
    }, LOCAL_VOICE_POLL_MS);
  }

  async function playAudio(samples: ArrayBuffer, sampleRate: number) {
    pendingSynthesisRef.current = Math.max(0, pendingSynthesisRef.current - 1);
    const result = pendingGenerationsRef.current.shift();
    if (!result || result.generation !== generationRef.current) {
      // Stale result from before stop() was called — discard it.
      notifySettle();
      return;
    }

    activeAudioRef.current += 1;
    callbacksRef.current.onSpeakingStart();
    const sentence: SentenceAudio = {
      text: result.text,
      gestures: result.gestures,
      durationMs: ((samples.byteLength / Float32Array.BYTES_PER_ELEMENT) / sampleRate) * 1000,
    };
    await getScheduler().enqueue(
      new Float32Array(samples),
      sampleRate,
      () => {
        activeAudioRef.current = Math.max(0, activeAudioRef.current - 1);
        notifySettle();
      },
      () => callbacksRef.current.onSentenceAudio?.(sentence),
    );
  }

  function flushPendingSpeech() {
    const pending = pendingSpeechRef.current.splice(0);
    pending.forEach((item) => queueSpeech(item.text, item.gestures));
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
        if (localRef.current) return;
        voiceReadyRef.current = true;
        setVoiceStatus("ready");
        setVoiceProgress(100);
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

      await playAudio(data.samples, data.sampleRate);
    };
    workerRef.current = worker;
    return worker;
  }

  async function loadVoice() {
    voiceReadyRef.current = false;
    setVoiceStatus("loading");
    setVoiceProgress(0);
    setVoiceDetail("");
    callbacksRef.current.onVoiceErrorChange("");
    const health = window.desktop ? await window.desktop.voiceHealth().catch(() => ({ ready: false })) : { ready: false };
    if (health.ready) {
      useLocal(describeVoice(health));
      return;
    }
    localRef.current = true; // so useKokoro() starts the fallback
    useKokoro();
  }

  function speak(text: string) {
    splitSpeechText(text).forEach((sentence) => queueSpeech(sentence));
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
      stopPolling();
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
    voiceEngine,
    loadVoice,
    speak,
    queueSpeech,
    stop,
    resumeAudioContext,
    getActivity: activitySnapshot,
  };
}

function describeVoice(health: { ready: boolean; engine?: string; voice?: string }) {
  return [health.engine, health.voice].filter(Boolean).join(" · ");
}
