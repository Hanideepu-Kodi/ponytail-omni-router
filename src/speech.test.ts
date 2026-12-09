import assert from "node:assert/strict";
import test from "node:test";
import { splitSpeechText, takeCompleteSentence, toSpeechText, verbalizeMath } from "./speech.ts";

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

test("speaks math in words instead of symbols", () => {
  assert.equal(toSpeechText("a^2 + b^2 = c^2"), "a squared plus b squared equals c squared");
  assert.equal(toSpeechText("$x^3 \\neq 2^n$"), "x cubed is not equal to 2 to the power of n");
  assert.equal(toSpeechText("Roughly 3/4 of tests, 50% faster."), "Roughly 3 over 4 of tests, 50 percent faster.");
  assert.equal(toSpeechText("\\frac{1}{2} \\times 4 ≈ 2"), "1 over 2 times 4 is approximately 2");
});

test("leaves ordinary prose alone when verbalizing math", () => {
  assert.equal(verbalizeMath("Hello, the local voice is ready."), "Hello, the local voice is ready.");
  assert.equal(toSpeechText("Line 42 is the flaky one."), "Line 42 is the flaky one.");
});

test("releases complete sentences while retaining a partial stream", () => {
  assert.deepEqual(takeCompleteSentence("[point] First sentence. Second is still"), {
    sentence: "First sentence.",
    raw: "[point] First sentence.",
    rest: "Second is still",
  });
  assert.deepEqual(takeCompleteSentence("Still waiting"), {
    sentence: "",
    raw: "",
    rest: "Still waiting",
  });
});

test("splits a completed response for low-latency replay", () => {
  assert.deepEqual(splitSpeechText("One. Two! Three?"), ["One.", "Two!", "Three?"]);
});
