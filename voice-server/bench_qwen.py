"""Benchmark Qwen3-TTS for Ponytail and design candidate voices.

1. VoiceDesign (1.7B): designs voices from text descriptions and saves a
   reference clip for each, plus Ponytail-style test lines.
2. Base (0.6B): clones the designed voices from those clips, which is the
   faster path the app would use at runtime.

Writes WAVs to samples/ and timings to samples/qwen_results.json.
"""
import gc
import json
import time
from pathlib import Path

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

OUT = Path(__file__).parent / "samples"
OUT.mkdir(exist_ok=True)

# Synthetic voices designed from descriptions: no real person's voice is used.
VOICES = {
    "british": "Male, early forties, warm low baritone with a relaxed southern English accent. Calm, dry sense of humour, unhurried and conversational, like a friendly shopkeeper who has seen it all.",
    "irish": "Male, early forties, warm baritone with a soft Irish accent. Easygoing and wry, conversational, with lively ups and downs in pitch.",
    "american": "Male, early forties, deep relaxed American voice with a slight Southern drawl. Laid-back, warm and amused, speaks like a patient mentor.",
}

REF_TEXT = (
    "Right, let's have a look at what you've got there. "
    "Hmm, see that bit on line twelve? That's your problem, I'd bet on it."
)

LINES = [
    "Hello. The local voice is ready.",
    "Honestly? It's the mock. Line forty two freezes the clock before the retry even runs.",
    "Two plus two is four, not five. Your test is wrong, not the code.",
    "Nice, that fixed it. What's next on the list?",
]


def peak_gb():
    return round(torch.cuda.max_memory_allocated() / 1e9, 2)


def timed(fn):
    torch.cuda.synchronize()
    start = time.perf_counter()
    wavs, sr = fn()
    torch.cuda.synchronize()
    seconds = time.perf_counter() - start
    audio = len(wavs[0]) / sr
    return wavs[0], sr, round(seconds, 2), round(audio, 2)


def load(name):
    torch.cuda.reset_peak_memory_stats()
    start = time.perf_counter()
    model = Qwen3TTSModel.from_pretrained(name, device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
    return model, round(time.perf_counter() - start, 1)


results = {"voice_design_1.7b": {}, "clone_0.6b": {}}

design, load_s = load("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign")
results["voice_design_1.7b"]["load_seconds"] = load_s
# Warm-up so the first timed line does not include CUDA kernel compilation.
design.generate_voice_design(text="Warming up.", language="English", instruct=VOICES["british"])

for voice, description in VOICES.items():
    wav, sr, gen, audio = timed(lambda: design.generate_voice_design(text=REF_TEXT, language="English", instruct=description))
    sf.write(OUT / f"ref_{voice}.wav", wav, sr)
    rows = []
    for i, line in enumerate(LINES):
        wav, sr, gen, audio = timed(lambda: design.generate_voice_design(text=line, language="English", instruct=description))
        sf.write(OUT / f"qwen-design_{voice}_{i + 1}.wav", wav, sr)
        rows.append({"line": i + 1, "gen_s": gen, "audio_s": audio, "rtf": round(gen / audio, 2)})
    results["voice_design_1.7b"][voice] = rows
    print(voice, rows, flush=True)
results["voice_design_1.7b"]["peak_vram_gb"] = peak_gb()

del design
gc.collect()
torch.cuda.empty_cache()

clone, load_s = load("Qwen/Qwen3-TTS-12Hz-0.6B-Base")
results["clone_0.6b"]["load_seconds"] = load_s
for voice in VOICES:
    prompt = clone.create_voice_clone_prompt(ref_audio=str(OUT / f"ref_{voice}.wav"), ref_text=REF_TEXT)
    clone.generate_voice_clone(text="Warming up.", language="English", voice_clone_prompt=prompt)
    rows = []
    for i, line in enumerate(LINES):
        wav, sr, gen, audio = timed(lambda: clone.generate_voice_clone(text=line, language="English", voice_clone_prompt=prompt))
        sf.write(OUT / f"qwen-clone_{voice}_{i + 1}.wav", wav, sr)
        rows.append({"line": i + 1, "gen_s": gen, "audio_s": audio, "rtf": round(gen / audio, 2)})
    results["clone_0.6b"][voice] = rows
    print("clone", voice, rows, flush=True)
results["clone_0.6b"]["peak_vram_gb"] = peak_gb()

(OUT / "qwen_results.json").write_text(json.dumps(results, indent=2))
print("done")
