import assert from "node:assert/strict";
import test from "node:test";
import { MIN_BEAT_GAP_MS, planWordBeats, splitWords, startCarry, TALK_POSES } from "./wordBeats.ts";

const plan = (text: string, msPerWord = 300, gestures: never[] | string[] = [], carry = startCarry()) =>
  planWordBeats({
    words: splitWords(text),
    durationMs: splitWords(text).length * msPerWord,
    gestures: gestures as never[],
    carry,
  });

test("changes pose after every 5 words when there is no punctuation", () => {
  const { beats } = plan("one two three four five six seven eight nine ten eleven twelve");
  assert.deepEqual(
    beats.map((beat) => beat.atMs),
    [5 * 300, 10 * 300],
  );
});

test("changes pose at a punctuation mark before 5 words are up", () => {
  const { beats } = plan("Okay, so the test is wrong here");
  // "Okay," ends a phrase: the next word ("so") starts a new pose; then 5 words later.
  assert.deepEqual(
    beats.map((beat) => beat.atMs),
    [1 * 300, 6 * 300],
  );
});

test("the 5-word count restarts after a punctuation change", () => {
  const { beats } = plan("one two, three four five six seven eight");
  // break before "three" (index 2), then 5 words later before "eight" (index 7)
  assert.deepEqual(
    beats.map((beat) => beat.atMs),
    [2 * 300, 7 * 300],
  );
});

test("a sentence ending carries over: the next sentence opens on a new pose", () => {
  const first = plan("The code is fine.");
  assert.equal(first.beats.length, 0);
  assert.equal(first.carry.breakPending, true);
  const second = plan("Your test is wrong.", 300, [], first.carry);
  assert.equal(second.beats[0]?.atMs, 0);
});

test("the first words of a reply don't trigger a change on their own", () => {
  assert.equal(plan("Hi there").beats.length, 0);
});

test("cued gestures take the first beats, talking poses fill the rest", () => {
  const { beats } = plan("Hi! Change the expected value to four, please", 300, ["wave"]);
  assert.equal(beats[0].pose, "wave");
  assert.equal(beats[0].atMs, 0);
  assert.equal(beats[0].talk, undefined);
  for (const beat of beats.slice(1)) {
    assert.ok(TALK_POSES.includes(beat.pose));
    assert.equal(beat.talk, true);
  }
});

test("never repeats the same pose on consecutive beats", () => {
  let carry = startCarry();
  const poses: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const result = plan("a b, c d. e f g h i j k l", 300, [], carry);
    poses.push(...result.beats.map((beat) => beat.pose));
    carry = result.carry;
  }
  for (let i = 1; i < poses.length; i += 1) assert.notEqual(poses[i], poses[i - 1]);
});

test("fast speech never changes pose faster than the minimum gap", () => {
  const { beats } = plan("a, b, c, d, e, f, g, h, i, j,", 100);
  for (let i = 1; i < beats.length; i += 1) {
    assert.ok(beats[i].atMs - beats[i - 1].atMs >= MIN_BEAT_GAP_MS);
  }
});

test("extra cued gestures that don't fit a beat still play during the sentence", () => {
  const { beats } = plan("That works fine", 1000, ["thumbs_up", "nod"]);
  assert.deepEqual(
    beats.map((beat) => beat.pose),
    ["thumbs_up", "nod"],
  );
});

test("splitWords keeps punctuation and joins a spaced dash to the word before", () => {
  assert.deepEqual(splitWords("Well — it's fine, really."), ["Well—", "it's", "fine,", "really."]);
  assert.deepEqual(
    plan("Well — it's fine").beats.map((beat) => beat.atMs),
    [300],
  );
});
