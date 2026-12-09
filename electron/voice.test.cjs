const assert = require("node:assert/strict");
const test = require("node:test");
const { createVoiceClient, parseVoiceUrl, parseWav, synthesisTimeoutMs } = require("./voice.cjs");

function wav(samples, sampleRate = 24000) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(s * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return new Uint8Array(Buffer.concat([header, data]));
}

test("only loopback http voice servers are allowed", () => {
  assert.equal(parseVoiceUrl("http://127.0.0.1:31480/"), "http://127.0.0.1:31480");
  assert.equal(parseVoiceUrl("http://localhost:31480"), "http://localhost:31480");
  assert.throws(() => parseVoiceUrl("http://192.168.1.5:31480"), /loopback/);
  assert.throws(() => parseVoiceUrl("https://voice.example.com"), /loopback/);
});

test("gives up on a stuck sentence quickly, scaled by its length", () => {
  assert.equal(synthesisTimeoutMs("x".repeat(100)), 10_000);
  assert.equal(synthesisTimeoutMs("x".repeat(600)), 30_000);
});

test("decodes 16-bit mono WAV", () => {
  const { samples, sampleRate } = parseWav(wav([0, 0.5, -0.5]));
  assert.equal(sampleRate, 24000);
  assert.equal(samples.length, 3);
  assert.ok(Math.abs(samples[1] - 0.5) < 0.001 && Math.abs(samples[2] + 0.5) < 0.001);
  assert.throws(() => parseWav(new Uint8Array(20)), /WAV/);
});

test("health reports not ready when the server is down", async () => {
  const client = createVoiceClient("http://127.0.0.1:1", async () => { throw new Error("ECONNREFUSED"); });
  assert.deepEqual(await client.health(), { ready: false });
});

test("synthesize posts text and decodes the reply", async () => {
  let sent;
  const client = createVoiceClient("http://127.0.0.1:31480", async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(wav([0.25]), { status: 200 });
  });
  const result = await client.synthesize("Hello there.");
  assert.deepEqual(sent, { url: "http://127.0.0.1:31480/synthesize", body: { text: "Hello there." } });
  assert.equal(result.samples.length, 1);
  await assert.rejects(client.synthesize(""), /1-600/);
});
