// Which drawings make up each pose, and their timing. Files live in
// assets/character/poses/ and are served at /character/poses/. Replace a
// placeholder by dropping a drawing with the same name there (see SPRITE.md).
import type { AgentState } from "../state/agentState.ts";
import type { Gesture } from "../reply/gestures.ts";
import type { PoseClips } from "./poseSequencer.ts";

const file = (name: string) => `/character/poses/${name}.webp`;
const held = (name: string, holdMs: number) => ({ frames: [{ file: file(name), ms: 0 }], holdMs });

/** Stop-motion runs "on twos": one drawing per 2 frames at 24 fps, so ~83 ms per step. */
export const STEP_MS = 83;

export const POSE_CLIPS: PoseClips = {
  neutral: held("neutral_1", 0),
  point: held("point_1", 1600),
  shrug: held("shrug_1", 1500),
  think: held("think_1", 1800),
  nod: {
    frames: [
      { file: file("nod_1"), ms: STEP_MS * 2 },
      // the head comes back up: the base drawing is the second nod frame
      { file: file("neutral_1"), ms: STEP_MS * 2 },
    ],
    loops: 2,
    holdMs: 200,
  },
  cross_arms: held("cross_arms_1", 2200),
  facepalm: held("facepalm_1", 1600),
  wave: {
    frames: [
      { file: file("wave_1"), ms: STEP_MS * 3 },
      { file: file("wave_2"), ms: STEP_MS * 3 },
    ],
    loops: 3,
    holdMs: 300,
  },
  thumbs_up: held("thumbs_up_1", 1600),
  hands_up: held("hands_up_1", 1500),
};

/** The pose the character settles into for each agent state when no gesture plays. */
export function basePoseFor(state: AgentState): Gesture {
  if (state === "thinking") return "think";
  if (state === "error") return "shrug";
  return "neutral";
}

export function allPoseFiles() {
  return [...new Set(Object.values(POSE_CLIPS).flatMap((clip) => clip.frames.map((frame) => frame.file)))];
}
