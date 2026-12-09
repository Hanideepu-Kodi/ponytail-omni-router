import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { GESTURES } from "../reply/gestures.ts";
import { allPoseFiles, basePoseFor, POSE_CLIPS } from "./poseClips.ts";
import { clipPlayMs, createPoseSequencer, type PoseClips } from "./poseSequencer.ts";

const frame = (file: string, ms = 0) => ({ file, ms });
const clips = Object.fromEntries(GESTURES.map((g) => [g, { frames: [frame(`${g}.webp`)], holdMs: 1000 }])) as PoseClips;
clips.neutral = { frames: [frame("neutral.webp")], holdMs: 0 };
clips.wave = { frames: [frame("wave1", 100), frame("wave2", 100)], loops: 2, holdMs: 300 };

test("shows the base pose until a gesture is cued", () => {
  const seq = createPoseSequencer(clips);
  const shown = seq.frameAt(0);
  assert.equal(shown.pose, "neutral");
  assert.equal(shown.nextChangeAt, Infinity);
});

test("a held gesture swaps in instantly, holds, then returns to base", () => {
  const seq = createPoseSequencer(clips);
  seq.cue("point", 1000);
  assert.equal(seq.frameAt(1000).file, "point.webp");
  assert.equal(seq.frameAt(1999).file, "point.webp");
  assert.equal(seq.frameAt(1000).nextChangeAt, 2000);
  assert.equal(seq.frameAt(2000).file, "neutral.webp");
});

test("multi-frame clips step through drawings, loop, then hold the last one", () => {
  const seq = createPoseSequencer(clips);
  seq.cue("wave", 0);
  const files = [0, 99, 100, 199, 200, 300, 399, 400, 699].map((t) => seq.frameAt(t).file);
  assert.deepEqual(files, ["wave1", "wave1", "wave2", "wave2", "wave1", "wave2", "wave2", "wave2", "wave2"]);
  assert.equal(seq.frameAt(0).nextChangeAt, 100);
  assert.equal(seq.frameAt(250).nextChangeAt, 300);
  assert.equal(seq.frameAt(450).nextChangeAt, 700);
  assert.equal(seq.frameAt(700).pose, "neutral");
});

test("repeating the same gesture produces a new frame key", () => {
  const seq = createPoseSequencer(clips);
  seq.cue("nod", 0);
  const first = seq.frameAt(10).key;
  seq.cue("nod", 20);
  assert.notEqual(seq.frameAt(30).key, first);
});

test("the base pose follows the agent state", () => {
  const seq = createPoseSequencer(clips);
  seq.setBase(basePoseFor("thinking"), 0);
  assert.equal(seq.frameAt(5).pose, "think");
  seq.cue("shrug", 10);
  assert.equal(seq.frameAt(20).pose, "shrug");
  assert.equal(seq.frameAt(2000).pose, "think");
  assert.equal(basePoseFor("speaking"), "neutral");
});

test("every gesture has drawings, and every drawing exists", () => {
  for (const gesture of GESTURES) {
    const clip = POSE_CLIPS[gesture];
    assert.ok(clip?.frames.length, gesture);
    assert.ok(clipPlayMs(clip) + clip.holdMs < 5000, `${gesture} is too long`);
  }
  const assets = fileURLToPath(new URL("../../assets/", import.meta.url));
  for (const file of allPoseFiles()) {
    assert.ok(existsSync(assets + file.replace(/^\//, "")), `missing ${file}`);
  }
});

test("a talking pose holds until the next cue or the end of speech", () => {
  const sequencer = createPoseSequencer(POSE_CLIPS, "neutral");
  sequencer.cue("shrug", 0, true);
  assert.equal(sequencer.frameAt(60_000).pose, "shrug");
  sequencer.endTalk();
  assert.equal(sequencer.frameAt(60_001).pose, "neutral");
  sequencer.cue("thumbs_up", 70_000);
  sequencer.endTalk(); // a cued gesture still finishes
  assert.equal(sequencer.frameAt(70_100).pose, "thumbs_up");
});
