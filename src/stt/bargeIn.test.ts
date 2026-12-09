import assert from "node:assert/strict";
import test from "node:test";
import { shouldBargeIn } from "./bargeIn.ts";

test("interrupts hands-free speaking once speech is confirmed sustained", () => {
  assert.equal(shouldBargeIn("speaking", "hands-free", "speech-real-start"), true);
});

test("does not interrupt on the earlier, unconfirmed speech-start event", () => {
  assert.equal(shouldBargeIn("speaking", "hands-free", "speech-start"), false);
});

test("never interrupts in push-to-talk mode", () => {
  assert.equal(shouldBargeIn("speaking", "push-to-talk", "speech-real-start"), false);
});

test("does nothing outside the speaking state", () => {
  assert.equal(shouldBargeIn("idle", "hands-free", "speech-real-start"), false);
  assert.equal(shouldBargeIn("listening", "hands-free", "speech-real-start"), false);
  assert.equal(shouldBargeIn("thinking", "hands-free", "speech-real-start"), false);
});
