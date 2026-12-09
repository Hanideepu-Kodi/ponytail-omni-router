// Enforces the product rule: Ponytail can read the user's screen and files,
// but the app has no ability to write, edit, create, or delete files.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repoRoot = path.join(__dirname, "..");

function sourceFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(c?js|mjs|tsx?)$/.test(entry.name) && !/\.test\./.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(repoRoot, "electron"));
  walk(path.join(repoRoot, "src"));
  return files;
}

const WRITE_APIS = [
  /\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|copyFile|copyFileSync|cpSync)\s*\(/,
  /\b(mkdir|mkdirSync|mkdtemp|mkdtempSync|rmdir|rmdirSync|rmSync|unlink|unlinkSync|rename|renameSync)\s*\(/,
  /\b(truncate|truncateSync|ftruncate|symlink|symlinkSync|link|linkSync|chmod|chmodSync|chown|chownSync|utimes|lutimes)\s*\(/,
  /\bfs(\.promises)?\.(rm|cp|write|open)\s*\(/,
  /\bflag:\s*["'][wa]/,
  /\bshell\.(openPath|trashItem|moveItemToTrash)\s*\(/,
  /\bshowSaveDialog\b/,
  /require\(["']child_process["']\)|from ["'](node:)?child_process["']/,
];

test("no source file uses a file-writing, deleting, or process-spawning API", () => {
  const offenders = [];
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, "utf8");
    for (const pattern of WRITE_APIS) {
      const match = text.match(pattern);
      if (match) offenders.push(`${path.relative(repoRoot, file)}: ${match[0]}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("only the read-only project reader may import the file system", () => {
  const importers = sourceFiles()
    .filter((file) => /require\(["'](node:)?fs(\/promises)?["']\)|from ["'](node:)?fs(\/promises)?["']/.test(fs.readFileSync(file, "utf8")))
    .map((file) => path.relative(repoRoot, file).split(path.sep).join("/"));
  assert.deepEqual(importers, ["electron/projectReader.cjs"]);
});

test("the preload bridge exposes no write capability to the page", () => {
  const preload = fs.readFileSync(path.join(__dirname, "preload.cjs"), "utf8");
  const exposed = [...preload.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(exposed.sort(), ["cancelChat", "chat", "chooseProject", "clearProject", "getConfig", "synthesize", "voiceHealth"]);
});
