// Read-only access to the user's project folder. This is the ONLY module in
// the app allowed to touch the file system (readonly.test.cjs enforces it),
// and it only ever lists directories and reads files. Nothing here writes.
const fs = require("node:fs/promises");
const path = require("node:path");

const IGNORED_DIRECTORIES = new Set([
  ".git", ".hg", ".svn", "node_modules", "dist", "build", "out", ".next", ".nuxt", ".turbo",
  ".venv", "venv", "env", "__pycache__", ".mypy_cache", ".pytest_cache", ".idea", ".vscode",
  "coverage", "target", "bin", "obj", ".cache", ".gradle", "Pods", ".dart_tool",
]);

// Files that commonly hold credentials. They are never listed or read.
const SECRET_PATTERNS = [
  /^\.env(?!\.example$)(\..*)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks|crt|cer|der|asc|gpg|kdbx)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)/i,
  /^(\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.htpasswd)$/i,
  /(^|[._-])(secrets?|credentials?|passwords?|passwd|tokens?)([._-]|$)/i,
  /api[-_]?key/i,
  /[._-]key[^/]*\.(txt|json|ya?ml)$/i,
  /service[-_]?account.*\.json$/i,
];

const MAX_LISTED_FILES = 3_000;
const MAX_FILE_BYTES = 200_000;
const MAX_FILE_CHARACTERS = 8_000;
const DEFAULT_BUDGET = 24_000;

function isSecretFile(name) {
  return SECRET_PATTERNS.some((pattern) => pattern.test(name));
}

function toPosix(relative) {
  return relative.split(path.sep).join("/");
}

/** Resolves a project-relative path and refuses anything outside the root. */
function resolveInside(root, relative) {
  const resolved = path.resolve(root, relative);
  const fromRoot = path.relative(root, resolved);
  if (!fromRoot || fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) return null;
  return resolved;
}

function looksBinary(buffer) {
  const sample = buffer.subarray(0, 8_000);
  return sample.includes(0);
}

function ago(mtimeMs, now) {
  const minutes = Math.round((now - mtimeMs) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function createProjectReader(rootPath) {
  const root = path.resolve(rootPath);

  async function listFiles() {
    const files = [];
    const queue = [""];
    while (queue.length && files.length < MAX_LISTED_FILES) {
      const relativeDir = queue.shift();
      let entries;
      try {
        entries = await fs.readdir(path.join(root, relativeDir), { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        // Symlinks are skipped so nothing can point the reader outside the root.
        if (entry.isSymbolicLink()) continue;
        const relative = path.join(relativeDir, entry.name);
        if (entry.isDirectory()) {
          if (!IGNORED_DIRECTORIES.has(entry.name)) queue.push(relative);
          continue;
        }
        if (!entry.isFile() || isSecretFile(entry.name)) continue;
        try {
          const stat = await fs.stat(path.join(root, relative));
          files.push({ path: toPosix(relative), size: stat.size, mtimeMs: stat.mtimeMs });
        } catch {
          // Vanished or unreadable; skip it.
        }
        if (files.length >= MAX_LISTED_FILES) break;
      }
    }
    return files;
  }

  /** Returns the file's text, or null for secrets, binaries, large or outside files. */
  async function readText(relative) {
    if (isSecretFile(path.basename(relative))) return null;
    const absolute = resolveInside(root, relative);
    if (!absolute) return null;
    try {
      const stat = await fs.lstat(absolute);
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null;
      const buffer = await fs.readFile(absolute, { flag: "r" });
      if (looksBinary(buffer)) return null;
      return buffer.toString("utf8");
    } catch {
      return null;
    }
  }

  /**
   * Builds a text block for the model: the file list, then the files the
   * question names, then the most recently edited files, within a budget.
   */
  async function buildContext(question, { budget = DEFAULT_BUDGET, now = Date.now() } = {}) {
    const files = await listFiles();
    const lowerQuestion = question.toLowerCase();
    const mentioned = files.filter((file) => {
      const base = file.path.split("/").pop().toLowerCase();
      return lowerQuestion.includes(base) || lowerQuestion.includes(file.path.toLowerCase());
    });
    const recent = [...files].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 4);
    const chosen = [...new Map([...mentioned, ...recent].map((file) => [file.path, file])).values()];

    const listing = files.slice(0, 300).map((file) => file.path).join("\n");
    let text = `Project "${path.basename(root)}" (read-only), ${files.length} files:\n${listing}${files.length > 300 ? "\n…" : ""}\n`;
    const included = [];

    for (const file of chosen) {
      if (text.length >= budget) break;
      const content = await readText(file.path);
      if (content === null) continue;
      const room = Math.min(MAX_FILE_CHARACTERS, budget - text.length);
      if (room < 400) break;
      const numbered = content
        .split(/\r?\n/)
        .map((line, index) => `${index + 1}| ${line}`)
        .join("\n");
      const clipped = numbered.length > room ? `${numbered.slice(0, room)}\n… (truncated)` : numbered;
      text += `\n--- ${file.path} (edited ${ago(file.mtimeMs, now)}) ---\n${clipped}\n`;
      included.push(file.path);
    }

    return { text, files: included, fileCount: files.length };
  }

  return { root, name: path.basename(root), listFiles, readText, buildContext };
}

module.exports = { createProjectReader, isSecretFile };
