import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { extractGestures, GESTURES } from "./gestures.ts";

const require = createRequire(import.meta.url);
const persona = require("../../electron/persona.cjs") as { GESTURES: string[]; systemPrompt: string };

test("renderer and system prompt agree on the gesture list", () => {
  assert.deepEqual([...GESTURES], persona.GESTURES);
  for (const gesture of GESTURES) assert.match(persona.systemPrompt, new RegExp(`\\[${gesture}\\]`));
});

test("system prompt states the read-only rule", () => {
  assert.match(persona.systemPrompt, /never write, edit, create, or delete files/);
});

test("extracts known gesture cues and keeps the words", () => {
  assert.deepEqual(extractGestures("[shrug] Honestly, [point] it's line 42."), {
    text: "Honestly, it's line 42.",
    gestures: ["shrug", "point"],
  });
  assert.deepEqual(extractGestures("[Thumbs Up] Nice."), { text: "Nice.", gestures: ["thumbs_up"] });
});

test("leaves unknown bracketed words for the speech cleaner", () => {
  assert.deepEqual(extractGestures("[dance] Hi."), { text: "[dance] Hi.", gestures: [] });
});
