export type PlaybackScheduler = {
  resumeAudioContext: () => void;
  enqueue: (
    samples: Float32Array<ArrayBuffer>,
    sampleRate: number,
    onEnded: () => void,
    onStart?: () => void,
  ) => Promise<void>;
  interrupt: () => void;
  dispose: () => void;
};

/**
 * Schedules synthesized speech clips back-to-back on a single AudioContext,
 * and can cut every scheduled/playing clip immediately for barge-in.
 */
export function createPlaybackScheduler(): PlaybackScheduler {
  let audioContext: AudioContext | undefined;
  let nextStartTime = 0;
  const activeSources = new Set<AudioBufferSourceNode>();
  const startTimers = new Set<ReturnType<typeof setTimeout> | undefined>();

  function ensureAudioContext() {
    audioContext ??= new AudioContext();
    return audioContext;
  }

  function resumeAudioContext() {
    const context = ensureAudioContext();
    if (context.state === "suspended") void context.resume();
  }

  async function enqueue(
    samples: Float32Array<ArrayBuffer>,
    sampleRate: number,
    onEnded: () => void,
    onStart?: () => void,
  ) {
    const context = ensureAudioContext();
    if (context.state === "suspended") await context.resume();

    const buffer = context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);

    const startTime = Math.max(context.currentTime + 0.03, nextStartTime);
    nextStartTime = startTime + buffer.duration;
    activeSources.add(source);
    // Fire onStart when this clip actually becomes audible, not when it is queued,
    // so gesture changes land on the sentence they belong to.
    const startTimer = onStart
      ? setTimeout(onStart, Math.max(0, (startTime - context.currentTime) * 1000))
      : undefined;
    startTimers.add(startTimer);
    source.onended = () => {
      clearTimeout(startTimer);
      startTimers.delete(startTimer);
      activeSources.delete(source);
      if (!activeSources.size) nextStartTime = 0;
      onEnded();
    };
    source.start(startTime);
  }

  function interrupt() {
    for (const source of activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // already stopped
      }
    }
    activeSources.clear();
    for (const timer of startTimers) clearTimeout(timer);
    startTimers.clear();
    nextStartTime = 0;
  }

  function dispose() {
    interrupt();
    audioContext?.close();
    audioContext = undefined;
  }

  return { resumeAudioContext, enqueue, interrupt, dispose };
}
