// Dev tooling (not part of the app): starts the local voice server if its
// Python environment is installed, otherwise exits quietly so the app falls
// back to the basic in-browser voice.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "voice-server");
const python = path.join(dir, ".venvs", "chatterbox", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const voice = process.env.PONYTAIL_VOICE || "american";

if (!existsSync(python)) {
  console.log("[voice] Expressive voice not installed (see voice-server/README.md). Using the basic voice.");
  process.exit(0);
}

const child = spawn(python, ["-I", path.join(dir, "server.py"), "--engine", "chatterbox-turbo", "--voice", voice], {
  cwd: dir,
  stdio: ["ignore", "inherit", "pipe"],
  env: { ...process.env, PYTHONIOENCODING: "utf-8" },
});
// Library warnings are noisy; only surface real failures.
child.stderr.on("data", (chunk) => {
  const text = String(chunk);
  if (/Traceback|Error/.test(text)) process.stderr.write(text);
});
const stop = () => child.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => {
  if (code) console.log(`[voice] Voice server stopped (exit ${code}). The app keeps using the basic voice.`);
  process.exit(0);
});
