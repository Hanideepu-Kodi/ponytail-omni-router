import assert from "node:assert/strict";
import test from "node:test";
import { stabilizeTranscript } from "./stabilize.ts";

test("treats everything as unstable on the first partial", () => {
  assert.deepEqual(stabilizeTranscript("", "Hello wor"), { stable: "", unstable: "Hello wor" });
});

test("drops a half-formed trailing word once the next decode completes it differently", () => {
  assert.deepEqual(stabilizeTranscript("Hello wor", "Hello world this"), {
    stable: "Hello",
    unstable: "world this",
  });
});

test("extends the stable prefix as consecutive decodes keep agreeing", () => {
  assert.deepEqual(stabilizeTranscript("Hello world this", "Hello world this octopus"), {
    stable: "Hello world this",
    unstable: "octopus",
  });
});

test("confirms the whole text once decodes stop changing", () => {
  assert.deepEqual(stabilizeTranscript("Hello world", "Hello world"), {
    stable: "Hello world",
    unstable: "",
  });
});

test("treats a divergence at the very first word as fully unstable", () => {
  assert.deepEqual(stabilizeTranscript("Yellow world", "Hello world"), {
    stable: "",
    unstable: "Hello world",
  });
});
