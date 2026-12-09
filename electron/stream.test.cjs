const assert = require("node:assert/strict");
const test = require("node:test");
const { parseOpenAiSseLine } = require("./stream.cjs");

test("reads text deltas from OpenAI-compatible SSE lines", () => {
  assert.equal(
    parseOpenAiSseLine('data: {"choices":[{"delta":{"content":"Hello"}}]}'),
    "Hello",
  );
  assert.equal(parseOpenAiSseLine("data: [DONE]"), null);
  assert.equal(parseOpenAiSseLine(": keep-alive"), undefined);
});

test("skips usage, reasoning, and malformed lines instead of failing the reply", () => {
  assert.equal(parseOpenAiSseLine('data: {"choices":[],"usage":{"total_tokens":5}}'), undefined);
  assert.equal(parseOpenAiSseLine('data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}'), undefined);
  assert.equal(parseOpenAiSseLine("data: {not json"), undefined);
});

test("surfaces explicit upstream error events", () => {
  assert.throws(() => parseOpenAiSseLine('data: {"error":{"message":"rate limited"}}'), /rate limited/);
});
