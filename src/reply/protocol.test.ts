import assert from "node:assert/strict";
import test from "node:test";
import { finalizeReply, parseReply } from "./protocol.ts";

test("separates spoken and displayed text", () => {
  const reply = parseReply("<say>[shrug] It's the mock.</say>\n<show>```py\nassert add(2, 2) == 4\n```</show>");
  assert.equal(reply.tagged, true);
  assert.equal(reply.sayComplete, true);
  assert.equal(reply.say, "[shrug] It's the mock.");
  assert.equal(reply.show, "```py\nassert add(2, 2) == 4\n```");
});

test("exposes partial spoken text while streaming and hides half-received tags", () => {
  assert.deepEqual(parseReply("<say>[point] Line 42 is wrong. It fre</s"), {
    say: "[point] Line 42 is wrong. It fre",
    sayComplete: false,
    show: "",
    tagged: true,
  });
  assert.equal(parseReply("<sa").tagged, false);
});

test("ignores text and reasoning outside the tags", () => {
  const reply = parseReply("Thinking Process: 1. Analyze...\n<think>hidden</think><say>[nod] Fifty one.</say>");
  assert.equal(reply.say, "[nod] Fifty one.");
  assert.equal(reply.show, "");
});

test("show is optional", () => {
  assert.deepEqual(finalizeReply("<say>[thumbs_up] Looks good to me.</say>"), {
    say: "[thumbs_up] Looks good to me.",
    show: "",
  });
});

test("falls back gracefully when the model ignores the format", () => {
  const reply = finalizeReply("The test fails because add is wrong. Fix line 3. Also consider more cases.\n```py\nx = 1\n```");
  assert.equal(reply.say, "The test fails because add is wrong. Fix line 3.");
  assert.match(reply.show, /```py/);
});
