// Stop-motion pose timing. Poses are whole drawings swapped instantly (no
// tweening). A gesture cue plays its clip, holds the last drawing, then the
// character falls back to the base pose for the current agent state.
import type { Gesture } from "../reply/gestures.ts";

export type PoseFrame = { file: string; ms: number };
export type PoseClip = {
  frames: PoseFrame[];
  /** How many times the frames play before the last one is held. */
  loops?: number;
  /** How long the last drawing stays up after the clip plays. */
  holdMs: number;
};
export type PoseClips = Record<Gesture, PoseClip>;
export type PoseFrameState = {
  pose: Gesture;
  file: string;
  /** Changes every time the drawing changes, including a repeat of the same pose. */
  key: string;
  /** When the drawing next changes, or Infinity if it is held. */
  nextChangeAt: number;
};

export function clipPlayMs(clip: PoseClip) {
  return clip.frames.reduce((sum, frame) => sum + frame.ms, 0) * (clip.loops ?? 1);
}

export function createPoseSequencer(clips: PoseClips, initialBase: Gesture = "neutral") {
  let base: Gesture = initialBase;
  let baseSince = 0;
  let cue: { pose: Gesture; at: number; id: number; holdMs: number; talk: boolean } | undefined;
  let cueCount = 0;

  function active(now: number) {
    if (!cue) return undefined;
    const clip = clips[cue.pose];
    if (now >= cue.at + clipPlayMs(clip) + cue.holdMs) {
      cue = undefined;
      return undefined;
    }
    return cue;
  }

  function frameOf(pose: Gesture, startedAt: number, now: number, endsAt: number, tag: string): PoseFrameState {
    const clip = clips[pose];
    const playMs = clipPlayMs(clip);
    const elapsed = Math.max(0, now - startedAt);
    if (elapsed >= playMs || clip.frames.length === 1) {
      const last = clip.frames.length - 1;
      return { pose, file: clip.frames[last].file, key: `${tag}:${last}`, nextChangeAt: endsAt };
    }
    const cycleMs = playMs / (clip.loops ?? 1);
    let t = elapsed % cycleMs;
    const cycleStart = startedAt + elapsed - t;
    for (let index = 0; index < clip.frames.length; index += 1) {
      const frame = clip.frames[index];
      if (t < frame.ms) {
        const cycle = Math.floor(elapsed / cycleMs);
        return {
          pose,
          file: frame.file,
          key: `${tag}:${cycle}:${index}`,
          nextChangeAt: Math.min(endsAt, cycleStart + clip.frames.slice(0, index + 1).reduce((s, f) => s + f.ms, 0)),
        };
      }
      t -= frame.ms;
    }
    const last = clip.frames.length - 1;
    return { pose, file: clip.frames[last].file, key: `${tag}:${last}`, nextChangeAt: endsAt };
  }

  return {
    /**
     * Play a gesture now, replacing any gesture in progress. A talking pose
     * (`talk`) holds until the next cue or `endTalk` instead of timing out.
     */
    cue(pose: Gesture, now: number, talk = false) {
      cueCount += 1;
      cue = { pose, at: now, id: cueCount, talk, holdMs: talk ? Infinity : clips[pose].holdMs };
    },
    /** Speech ended: drop a held talking pose (a cued gesture still finishes). */
    endTalk() {
      if (cue?.talk) cue = undefined;
    },
    /** The pose shown when no gesture is playing (follows the agent state). */
    setBase(pose: Gesture, now: number) {
      if (pose === base) return;
      base = pose;
      baseSince = now;
    },
    frameAt(now: number): PoseFrameState {
      const current = active(now);
      if (current) {
        const clip = clips[current.pose];
        const endsAt = current.at + clipPlayMs(clip) + current.holdMs;
        return frameOf(current.pose, current.at, now, endsAt, `cue${current.id}`);
      }
      return frameOf(base, baseSince, now, Infinity, `base:${base}`);
    },
  };
}
