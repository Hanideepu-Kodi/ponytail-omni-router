import { useCallback, useEffect, useRef, useState } from "react";
import type { Gesture } from "../reply/gestures";
import type { AgentState } from "../state/agentState";
import { allPoseFiles, basePoseFor, POSE_CLIPS } from "./poseClips";

import { clipPlayMs, createPoseSequencer, type PoseFrameState } from "./poseSequencer";
import { planWordBeats, splitWords, startCarry, type Beat, type BeatCarry } from "./wordBeats";
import type { SentenceAudio } from "../tts/ttsClient";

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

  // Word beats count across the sentences of one reply; a new reply starts fresh.
  const carryRef = useRef<BeatCarry>(startCarry());
  /** Pending beats of the sentence being spoken; dropped when speech ends or is cut off. */
  const speechBeatsRef = useRef<number[]>([]);
  useEffect(() => {
    sequencerRef.current.setBase(basePoseFor(state), performance.now());
    if (state !== "speaking") {
      carryRef.current = startCarry();
      speechBeatsRef.current.forEach((id) => window.clearTimeout(id));
      speechBeatsRef.current = [];
      sequencerRef.current.endTalk();
    }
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
      speechBeatsRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  /** Replaces any queued pose changes with these, timed from now. */
  const schedule = useCallback(
    (beats: Beat[], queue: { current: number[] }) => {
      for (const ref of [queuedRef, speechBeatsRef]) {
        ref.current.forEach((id) => window.clearTimeout(id));
        ref.current = [];
      }
      for (const beat of beats) {
        if (beat.atMs <= 0) {
          sequencerRef.current.cue(beat.pose, performance.now(), beat.talk);
          continue;
        }
        queue.current.push(
          window.setTimeout(() => {
            sequencerRef.current.cue(beat.pose, performance.now(), beat.talk);
            refresh();
          }, beat.atMs),
        );
      }
      refresh();
    },
    [refresh],
  );

  /** Plays gestures in order outside speech (e.g. an error): the first now, each next after the previous clip. */
  const cue = useCallback(
    (gestures: Gesture[]) => {
      let atMs = 0;
      const beats = gestures.map((pose) => {
        const beat = { atMs, pose };
        const clip = POSE_CLIPS[pose];
        atMs += clipPlayMs(clip) + Math.min(clip.holdMs, MAX_HOLD_BETWEEN_CUES_MS);
        return beat;
      });
      schedule(beats, queuedRef);
    },
    [schedule],
  );

  /** A sentence started playing: its cued gestures, then a pose change every few words or at punctuation. */
  const speakSentence = useCallback(
    (sentence: SentenceAudio) => {
      const plan = planWordBeats({
        words: splitWords(sentence.text),
        durationMs: sentence.durationMs,
        gestures: sentence.gestures,
        carry: carryRef.current,
      });
      carryRef.current = plan.carry;
      if (plan.beats.length) schedule(plan.beats, speechBeatsRef);
    },
    [schedule],
  );

  return { pose: frame.pose, file: frame.file, files: POSE_FILES, popRef, cue, speakSentence };
}
