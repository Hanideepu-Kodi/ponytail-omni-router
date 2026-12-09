export type PlaybackScheduler = {
  resumeAudioContext: () => void;
  enqueue: (samples: Float32Array<ArrayBuffer>, sampleRate: number, onEnded: () => void) => Promise<void>;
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

  function ensureAudioContext() {
    audioContext ??= new AudioContext();
    return audioContext;
  }

  function resumeAudioContext() {
    const context = ensureAudioContext();
    if (context.state === "suspended") void context.resume();
  }

  async function enqueue(samples: Float32Array<ArrayBuffer>, sampleRate: number, onEnded: () => void) {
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
    source.onended = () => {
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
    nextStartTime = 0;
  }

  function dispose() {
    interrupt();
    audioContext?.close();
    audioContext = undefined;
  }

  return { resumeAudioContext, enqueue, interrupt, dispose };
}
