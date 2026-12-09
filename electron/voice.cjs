// Client for the local voice server (voice-server/server.py). Loopback only:
// spoken text can contain code or screen details and never leaves the machine.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const MAX_TEXT_CHARACTERS = 600;

/**
 * A healthy GPU makes a sentence in well under real time (~1-3 s). If another
 * app hogs the GPU, give up quickly so the app can fall back to the basic voice.
 */
function synthesisTimeoutMs(text) {
  return Math.min(30_000, 4_000 + text.length * 60);
}

function parseVoiceUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error("VOICE_SERVER_URL must be an http:// loopback address.");
  }
  return url.origin;
}

/** Decodes a 16-bit PCM mono WAV into float samples. */
function parseWav(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const tag = (offset) => String.fromCharCode(...buffer.subarray(offset, offset + 4));
  if (buffer.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV file.");

  let sampleRate = 0;
  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      const format = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const bits = view.getUint16(body + 14, true);
      if (format !== 1 || channels !== 1 || bits !== 16) throw new Error("Expected 16-bit mono PCM.");
      sampleRate = view.getUint32(body + 4, true);
    } else if (id === "data") {
      if (!sampleRate) throw new Error("WAV data before format.");
      const count = Math.floor(Math.min(size, buffer.byteLength - body) / 2);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i += 1) samples[i] = view.getInt16(body + i * 2, true) / 32768;
      return { samples, sampleRate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error("WAV has no audio data.");
}

function createVoiceClient(origin, fetchImpl = fetch) {
  return {
    origin,
    async health() {
      try {
        const response = await fetchImpl(`${origin}/health`, { signal: AbortSignal.timeout(1500) });
        if (!response.ok) return { ready: false };
        const body = await response.json();
        return { ready: body.ready === true, engine: String(body.engine ?? ""), voice: String(body.voice ?? "") };
      } catch {
        return { ready: false };
      }
    },
    async synthesize(text) {
      if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT_CHARACTERS) {
        throw new Error("Speech text must be 1-600 characters.");
      }
      const response = await fetchImpl(`${origin}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(synthesisTimeoutMs(text)),
      });
      if (!response.ok) throw new Error(`Voice server returned HTTP ${response.status}.`);
      return parseWav(new Uint8Array(await response.arrayBuffer()));
    },
  };
}

module.exports = { createVoiceClient, parseVoiceUrl, parseWav, synthesisTimeoutMs };
