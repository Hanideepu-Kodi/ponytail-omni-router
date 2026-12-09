"""Ponytail's local voice server.

Loopback-only HTTP service: text in, 16-bit mono WAV out. The Electron main
process calls it; the renderer never talks to it directly.

    GET  /health      -> {"ready": true, "engine": "...", "voice": "...", "sample_rate": 24000}
    POST /synthesize  {"text": "..."} -> audio/wav

Run with the venv that matches the engine, e.g.
    .venvs/qwen/Scripts/python server.py --engine qwen-clone --voice british
"""
import argparse
import io
import json
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
VOICES_DIR = HERE / "voices"
MAX_TEXT_CHARACTERS = 600


class QwenCloneEngine:
    """Qwen3-TTS Base model cloning a designed reference voice."""

    name = "qwen-clone"

    def __init__(self, voice: str, model_id: str):
        import torch
        from qwen_tts import Qwen3TTSModel

        meta = json.loads((VOICES_DIR / f"{voice}.json").read_text())
        self.model = Qwen3TTSModel.from_pretrained(model_id, device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
        self.prompt = self.model.create_voice_clone_prompt(ref_audio=str(VOICES_DIR / f"{voice}.wav"), ref_text=meta["ref_text"])
        self.sample_rate = None
        self.synthesize("Ready.")

    def synthesize(self, text: str) -> np.ndarray:
        wavs, sr = self.model.generate_voice_clone(text=text, language="English", voice_clone_prompt=self.prompt)
        self.sample_rate = sr
        return np.asarray(wavs[0], dtype=np.float32)


class ChatterboxEngine:
    """Chatterbox-Turbo cloning a designed reference voice."""

    name = "chatterbox-turbo"

    def __init__(self, voice: str, model_id: str = ""):
        from chatterbox.tts_turbo import ChatterboxTurboTTS

        self.model = ChatterboxTurboTTS.from_pretrained(device="cuda")
        self.model.prepare_conditionals(str(VOICES_DIR / f"{voice}.wav"))
        self.sample_rate = self.model.sr
        self.synthesize("Ready.")

    def synthesize(self, text: str) -> np.ndarray:
        # Same steps as ChatterboxTurboTTS.generate, plus a length cap. Its own
        # limit is 1000 speech tokens (~40 s): when the model fails to stop, it
        # babbles that long. Speech is ~25 tokens/s and ~14 characters/s, so cap
        # at about twice the expected length and reject anything that hits it.
        import torch
        from chatterbox.models.s3gen.const import S3GEN_SIL
        from chatterbox.tts_turbo import punc_norm

        model = self.model
        cap = max_speech_tokens(text)
        tokens = model.tokenizer(punc_norm(text), return_tensors="pt", padding=True, truncation=True).input_ids.to(model.device)
        speech = model.t3.inference_turbo(
            t3_cond=model.conds.t3, text_tokens=tokens, temperature=0.8, top_k=1000, top_p=0.95,
            repetition_penalty=1.2, max_gen_len=cap,
        )
        if speech.numel() >= cap:
            raise RunawaySpeech(f"speech hit the {cap}-token cap")
        speech = speech[speech < 6561].to(model.device)
        speech = torch.cat([speech, torch.tensor([S3GEN_SIL] * 3, device=model.device).long()])
        wav, _ = model.s3gen.inference(speech_tokens=speech, ref_dict=model.conds.gen, n_cfm_timesteps=2)
        wav = model.watermarker.apply_watermark(wav.squeeze(0).detach().cpu().numpy(), sample_rate=model.sr)
        return np.asarray(wav, dtype=np.float32)


class RunawaySpeech(RuntimeError):
    """The model did not stop speaking; the app should use its fallback voice."""


def max_speech_tokens(text: str) -> int:
    return int(min(1000, max(120, 40 + len(text) * 3.6)))


ENGINES = {"qwen-clone": QwenCloneEngine, "chatterbox-turbo": ChatterboxEngine}


def to_wav_bytes(samples: np.ndarray, sample_rate: int) -> bytes:
    peak = float(np.max(np.abs(samples))) if samples.size else 0.0
    if peak > 1.0:
        samples = samples / peak
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2")
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(sample_rate)
        out.writeframes(pcm.tobytes())
    return buffer.getvalue()


def make_handler(engine, voice: str):
    lock = threading.Lock()  # one GPU synthesis at a time

    class Handler(BaseHTTPRequestHandler):
        def _json(self, status: int, payload: dict):
            body = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path != "/health":
                return self._json(404, {"error": "not found"})
            self._json(200, {"ready": True, "engine": engine.name, "voice": voice, "sample_rate": engine.sample_rate})

        def do_POST(self):
            if self.path != "/synthesize":
                return self._json(404, {"error": "not found"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 16_384:
                    return self._json(400, {"error": "bad request size"})
                text = str(json.loads(self.rfile.read(length)).get("text", "")).strip()
            except (ValueError, json.JSONDecodeError):
                return self._json(400, {"error": "invalid JSON"})
            if not text or len(text) > MAX_TEXT_CHARACTERS:
                return self._json(400, {"error": "text must be 1-600 characters"})
            started = time.perf_counter()
            try:
                with lock:
                    try:
                        samples = engine.synthesize(text)
                    except RunawaySpeech:
                        samples = engine.synthesize(text)  # sampling is random; one retry usually stops cleanly
            except RunawaySpeech:
                return self._json(503, {"error": "speech did not stop; use the fallback voice"})
            except Exception as error:  # keep serving; the app falls back for this sentence
                return self._json(500, {"error": type(error).__name__})
            body = to_wav_bytes(samples, engine.sample_rate)
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Synthesis-Seconds", f"{time.perf_counter() - started:.3f}")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt, *args):
            pass  # never log the user's text

    return Handler


def main():
    parser = argparse.ArgumentParser(description="Ponytail local voice server")
    parser.add_argument("--engine", choices=sorted(ENGINES), required=True)
    parser.add_argument("--voice", default="british")
    parser.add_argument("--model", default="Qwen/Qwen3-TTS-12Hz-0.6B-Base")
    parser.add_argument("--port", type=int, default=31480)
    args = parser.parse_args()

    started = time.perf_counter()
    engine = ENGINES[args.engine](args.voice, args.model)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(engine, args.voice))
    print(f"ready engine={engine.name} voice={args.voice} port={args.port} load={time.perf_counter() - started:.1f}s", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
