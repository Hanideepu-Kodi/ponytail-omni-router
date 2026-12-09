import { createReadStream, existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const require = createRequire(import.meta.url);

// @ricky0123/vad-web loads its AudioWorklet bundle, ONNX model, and the
// onnxruntime-web wasm runtime from fixed filenames under a configurable
// "asset path" prefix — see src/stt/vad.ts. Rather than committing these
// vendor binaries into the repo (the project already avoids that for
// Kokoro's voice file, fetching it at runtime instead), serve them straight
// out of node_modules under /vad/ in dev and copy them into the build output
// at build time.
function vadAssetsPlugin(): Plugin {
  const vadDist = dirname(require.resolve("@ricky0123/vad-web/package.json")) + "/dist";
  const ortDist = dirname(require.resolve("@ricky0123/vad-web/node_modules/onnxruntime-web/package.json", {
    paths: [vadDist],
  })) + "/dist";
  const files: Record<string, string> = {
    "vad.worklet.bundle.min.js": join(vadDist, "vad.worklet.bundle.min.js"),
    "silero_vad_v5.onnx": join(vadDist, "silero_vad_v5.onnx"),
    "ort-wasm-simd-threaded.wasm": join(ortDist, "ort-wasm-simd-threaded.wasm"),
    // onnxruntime-web's wasm backend dynamically imports this loader module
    // alongside the .wasm binary — both must be served from the same path.
    "ort-wasm-simd-threaded.mjs": join(ortDist, "ort-wasm-simd-threaded.mjs"),
  };

  return {
    name: "vad-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url;
        if (!url || !url.startsWith("/vad/")) return next();
        const name = url.slice("/vad/".length).split("?")[0];
        const filePath = files[name];
        if (!filePath || !existsSync(filePath)) return next();
        if (/\.m?js$/.test(name)) res.setHeader("Content-Type", "text/javascript");
        else if (name.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        else res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Content-Length", statSync(filePath).size);
        createReadStream(filePath).pipe(res);
      });
    },
    generateBundle() {
      for (const [name, filePath] of Object.entries(files)) {
        this.emitFile({ type: "asset", fileName: `vad/${name}`, source: require("node:fs").readFileSync(filePath) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), vadAssetsPlugin()],
  publicDir: "assets",
  server: {
    strictPort: true,
  },
  worker: {
    format: "es",
  },
});
