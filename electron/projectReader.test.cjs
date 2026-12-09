const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createProjectReader, isSecretFile } = require("./projectReader.cjs");

// Test fixture setup only; the reader under test never writes.
function makeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ponytail-reader-"));
  const put = (relative, content) => {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), content);
  };
  put("src/add.py", "def add(a, b):\n    return a - b\n");
  put("tests/test_add.py", "from src.add import add\n\ndef test_add():\n    assert add(2, 2) == 4\n");
  put("README.md", "# demo\n");
  put(".env", "SECRET=1\n");
  put(".env.example", "SECRET=\n");
  put("freellmAPIkey.txt", "freellmapi-abc\n");
  put("config/service-account.json", "{}\n");
  put("node_modules/lib/index.js", "module.exports = 1;\n");
  put("logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]));
  put("src/tokenizer.py", "def tokenize(): pass\n");
  const old = new Date(Date.now() - 3 * 86_400_000);
  fs.utimesSync(path.join(root, "README.md"), old, old);
  return root;
}

test("recognises credential files", () => {
  for (const name of [".env", ".env.local", "id_rsa", "server.pem", "freellmAPIkey.txt", "api_key.json", "secrets.yaml", "auth-token.json", "service-account.json", ".npmrc"]) {
    assert.equal(isSecretFile(name), true, name);
  }
  for (const name of [".env.example", "tokenizer.py", "keyboard.ts", "App.tsx", "monkey.txt", "passwordReset.test.tsx"]) {
    assert.equal(isSecretFile(name), false, name);
  }
});

test("lists project files but skips secrets and dependency folders", async () => {
  const reader = createProjectReader(makeProject());
  const paths = (await reader.listFiles()).map((f) => f.path).sort();
  assert.deepEqual(paths, [".env.example", "README.md", "logo.png", "src/add.py", "src/tokenizer.py", "tests/test_add.py"]);
});

test("never reads secrets, binaries, or paths outside the project", async () => {
  const reader = createProjectReader(makeProject());
  assert.equal(await reader.readText(".env"), null);
  assert.equal(await reader.readText("freellmAPIkey.txt"), null);
  assert.equal(await reader.readText("logo.png"), null);
  assert.equal(await reader.readText("../outside.txt"), null);
  assert.equal(await reader.readText(path.resolve("/Windows/win.ini")), null);
  assert.match(await reader.readText("src/add.py"), /return a - b/);
});

test("builds context from named and recently edited files, with line numbers", async () => {
  const reader = createProjectReader(makeProject());
  const context = await reader.buildContext("why does test_add.py fail?");
  assert.ok(context.files.includes("tests/test_add.py"));
  assert.ok(context.files.includes("src/add.py"));
  assert.match(context.text, /--- tests\/test_add\.py \(edited just now\) ---\n1\| from src\.add import add/);
  assert.doesNotMatch(context.text, /SECRET=1|freellmapi-abc/);
});

test("respects the character budget", async () => {
  const reader = createProjectReader(makeProject());
  const context = await reader.buildContext("hi", { budget: 600 });
  assert.ok(context.text.length < 1_200);
});
