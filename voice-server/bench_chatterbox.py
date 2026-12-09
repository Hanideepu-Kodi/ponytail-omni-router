"""Benchmark Chatterbox-Turbo for Ponytail.

Clones each voice designed by bench_qwen.py (samples/ref_<voice>.wav), so
both engines speak with the same synthetic voices. Also tries Turbo's native
paralinguistic tags. Writes WAVs and samples/chatterbox_results.json.
"""
import json
import time
from pathlib import Path

import torch
import torchaudio as ta
from chatterbox.tts_turbo import ChatterboxTurboTTS

OUT = Path(__file__).parent / "samples"
LINES = [
    "Hello. The local voice is ready.",
    "Honestly? It's the mock. Line forty two freezes the clock before the retry even runs.",
    "Two plus two is four, not five. Your test is wrong, not the code.",
    "Nice, that fixed it. What's next on the list?",
    "Oh, you renamed the variable but not the import [chuckle], classic.",
]

torch.cuda.reset_peak_memory_stats()
start = time.perf_counter()
model = ChatterboxTurboTTS.from_pretrained(device="cuda")
results = {"load_seconds": round(time.perf_counter() - start, 1)}

for voice in ("british", "irish", "american"):
    ref = OUT / f"ref_{voice}.wav"
    model.generate("Warming up.", audio_prompt_path=str(ref))
    rows = []
    for i, line in enumerate(LINES):
        torch.cuda.synchronize()
        t0 = time.perf_counter()
        wav = model.generate(line, audio_prompt_path=str(ref))
        torch.cuda.synchronize()
        gen = time.perf_counter() - t0
        audio = wav.shape[-1] / model.sr
        ta.save(str(OUT / f"chatterbox_{voice}_{i + 1}.wav"), wav.cpu(), model.sr)
        rows.append({"line": i + 1, "gen_s": round(gen, 2), "audio_s": round(audio, 2), "rtf": round(gen / audio, 2)})
    results[voice] = rows
    print(voice, rows, flush=True)

results["peak_vram_gb"] = round(torch.cuda.max_memory_allocated() / 1e9, 2)
(OUT / "chatterbox_results.json").write_text(json.dumps(results, indent=2))
print("done")
