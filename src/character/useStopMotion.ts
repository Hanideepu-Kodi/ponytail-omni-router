import { useCallback, useEffect, useRef, useState } from "react";
import type { Gesture } from "../reply/gestures";
import type { AgentState } from "../state/agentState";
import { allPoseFiles, basePoseFor, POSE_CLIPS } from "./poseClips";

import { clipPlayMs, createPoseSequencer, type PoseFrameState } from "./poseSequencer";

/** Every drawing stays mounted (and decoded); only the current one is visible, so swaps never blank. */
const POSE_FILES = allPoseFiles();

/** Longest a cued gesture holds before the next one in the same sentence plays. */
const MAX_HOLD_BETWEEN_CUES_MS = 700;

export function useStopMotion(state: AgentState) {
  const sequencerRef = useRef(createPoseSequencer(POSE_CLIPS, basePoseFor(state)));
  const [frame, setFrame] = useState<PoseFrameState>(() => sequencerRef.current.frameAt(performance.now()));
  const timerRef = useRef<number | undefined>(undefined);
  const queuedRef = useRef<number[]>([]);

  const refresh = useCallback(() => {
    window.clearTimeout(timerRef.current);
    const now = performance.now();
    const next = sequencerRef.current.frameAt(now);
    setFrame((previous) => (previous.key === next.key ? previous : next));
    if (Number.isFinite(next.nextChangeAt)) {
      timerRef.current = window.setTimeout(refresh, Math.max(10, next.nextChangeAt - now));
    }
  }, []);

  useEffect(() => {
    sequencerRef.current.setBase(basePoseFor(state), performance.now());
    refresh();
  }, [state, refresh]);

  // Each new drawing lands with a one-step squash, like a puppet set down.
  const popRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = popRef.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    element.animate(
      [
        { transform: "scale(1.012, 0.99) translateY(0.3%)" },
        { transform: "scale(0.996, 1.006) translateY(-0.2%)", offset: 0.5 },
        { transform: "none" },
      ],
      { duration: 166, easing: "steps(2, start)" },
    );
  }, [frame.key]);

  useEffect(() => {
    return () => {
      window.clearTimeout(timerRef.current);
      queuedRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  /** Plays gestures in order: the first now, each next one after the previous clip. */
  const cue = useCallback(
    (gestures: Gesture[]) => {
      queuedRef.current.forEach((id) => window.clearTimeout(id));
      queuedRef.current = [];
      let delay = 0;
      for (const gesture of gestures) {
        if (delay === 0) {
          sequencerRef.current.cue(gesture, performance.now());
        } else {
          queuedRef.current.push(
            window.setTimeout(() => {
              sequencerRef.current.cue(gesture, performance.now());
              refresh();
            }, delay),
          );
        }
        const clip = POSE_CLIPS[gesture];
        delay += clipPlayMs(clip) + Math.min(clip.holdMs, MAX_HOLD_BETWEEN_CUES_MS);
      }
      refresh();
    },
    [refresh],
  );

  return { pose: frame.pose, file: frame.file, files: POSE_FILES, popRef, cue };
}
