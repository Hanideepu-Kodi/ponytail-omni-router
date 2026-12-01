import assert from "node:assert/strict";
import test from "node:test";
import { splitSpeechText, takeCompleteSentence, toSpeechText } from "./speech.ts";

test("turns common model formatting into natural spoken text", () => {
  assert.equal(
    toSpeechText("## Result\n- **I'm ready**, [open the guide](https://example.com).\n- [smiles] Continue."),
    "Result I'm ready, open the guide. Continue.",
  );
});

test("does not read code blocks, URLs, or decorative punctuation", () => {
  assert.equal(
    toSpeechText("Use `npm run dev`.\n```js\nconsole.log('hello')\n```\nMore: https://example.com/docs"),
    "Use npm run dev. Code example omitted. More:",
  );
});

test("releases complete sentences while retaining a partial stream", () => {
  assert.deepEqual(takeCompleteSentence("First sentence. Second is still"), {
    sentence: "First sentence.",
    rest: "Second is still",
  });
  assert.deepEqual(takeCompleteSentence("Still waiting"), {
    sentence: "",
    rest: "Still waiting",
  });
});

test("splits a completed response for low-latency replay", () => {
  assert.deepEqual(splitSpeechText("One. Two! Three?"), ["One.", "Two!", "Three?"]);
});
