import assert from "node:assert/strict";
import test from "node:test";
import { toSpeechText } from "./speech.ts";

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
