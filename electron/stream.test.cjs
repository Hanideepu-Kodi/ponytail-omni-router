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
