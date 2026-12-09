# Ponytail voice server

Local, loopback-only text-to-speech for Ponytail. The Electron main process
sends each sentence to `POST /synthesize` and plays the WAV it gets back. If
the server is not running, the app uses the basic in-browser Kokoro voice and
switches over by itself once the server is up.

- Engine: [Chatterbox-Turbo](https://github.com/resemble-ai/chatterbox) on the GPU
  (about 0.65 s to make 1 s of audio on an RTX 3070, ~3 GB of video memory).
- Voice: `voices/american.wav`, a synthetic voice designed with Qwen3-TTS
  VoiceDesign from a text description (see `voices/american.json`). No real
  person's voice is used.

## Install (Windows, NVIDIA GPU, Python 3.11)

```powershell
python -m venv voice-server\.venvs\chatterbox
voice-server\.venvs\chatterbox\Scripts\python -m pip install -r voice-server\requirements-chatterbox.txt
```

The first start downloads the model (~1.5 GB) from Hugging Face.

## Run

`npm run dev` starts it automatically. On its own: `npm run voice`.
Pick another voice file with `PONYTAIL_VOICE=<name>` (looks for `voices/<name>.wav`).

## Benchmarks

`bench_qwen.py` designs the candidate voices and times Qwen3-TTS;
`bench_chatterbox.py` times Chatterbox-Turbo on the same voices. Qwen3-TTS was
about 3x slower than real time on an RTX 3070, so it is used only to design voices.
