const assert = require("node:assert/strict");
const test = require("node:test");
const { attachContext } = require("./contextMessage.cjs");

const history = [
  { role: "user", content: "earlier" },
  { role: "assistant", content: "<say>[nod] Sure.</say>" },
  { role: "user", content: "why does this fail?" },
];

test("leaves messages untouched when there is no context", () => {
  assert.equal(attachContext(history), history);
});

test("adds project files to the last user message only", () => {
  const result = attachContext(history, { projectText: "1| x = 1" });
  assert.deepEqual(result.slice(0, 2), history.slice(0, 2));
  assert.equal(result[2].content, "why does this fail?\n\n<project_files>\n1| x = 1\n</project_files>");
});

test("attaches a screenshot as an image part", () => {
  const result = attachContext(history, { imageDataUrl: "data:image/jpeg;base64,AAA" });
  assert.equal(result[2].content[0].type, "text");
  assert.match(result[2].content[0].text, /screenshot/);
  assert.deepEqual(result[2].content[1], { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAA" } });
  assert.equal(typeof result[0].content, "string");
});
