# ponytail-omni-router
Ponytail is a voice-first desktop QA companion. It looks at what you are working
on (your screen and your source files), works out what you are trying to do, and
answers the way a colleague would: short and to the point. It is strictly
read-only: the app has no ability to write, edit, create, or delete files.

**How it works:** see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for diagrams
of every part, how a question flows through them, and how the character moves.

## Model endpoint

The app talks to any OpenAI-compatible endpoint. The default is the
[FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) desktop app on
`http://127.0.0.1:31415/v1`, which routes across free tiers using your own
provider keys.

Copy `.env.example` to `.env.local` (ignored by git) and set `LLM_API_KEY` to
FreeLLMAPI's unified key. `LLM_MODEL` defaults to `auto`; point it at a named
fallback chain (`auto:<name>`) to control which providers see your prompts.
The older `OMNIROUTE_*` names are still read for compatibility.

## What Ponytail can see

- **Screen:** with "Sees screen" on, each question carries a screenshot of the
  display under your cursor. It lives in memory for that one request and is
  sent to `LLM_VISION_MODEL`; text-only turns use the faster `LLM_MODEL`.
- **Project files:** choose a folder (or set `PONYTAIL_PROJECT_DIR`). Each
  question includes the file list plus the files you name and the ones you
  edited most recently, with line numbers. Secrets (`.env`, keys,
  credentials), binaries, dependency folders and symlinks are never read.

Read-only is enforced in code, not just in the prompt: all file access lives in
`electron/projectReader.cjs`, which only lists and reads, and
`electron/readonly.test.cjs` fails the build if any source file uses a
file-writing, deleting, or process-spawning API. The app does not even save its
own settings.

## Reply format

The model answers as `<say>…</say>` (one or two spoken sentences, with
`[gesture]` cues) plus an optional `<show>…</show>` (Markdown and LaTeX for the
screen). Only `<say>` is spoken; each sentence starts playing as soon as it has
streamed in, and its gesture fires when its audio starts. See
`electron/persona.cjs` and `src/reply/`.

## Character

Animation is moving to stop-motion pose swaps (PNGtuber style): held poses
that hard-cut on each gesture cue, with no lip-sync. The approved identity
reference lives in [`assets/character`](assets/character/SPRITE.md).

## Run the app

Start the FreeLLMAPI desktop app first, then:

```powershell
npm install
npm run dev
```

The header shows the router status (offline, key rejected, or the model name).

The free quantized Kokoro model prepares automatically at launch and remains
cached after its first download. The app uses the `am_fenrir` voice and performs
synthesis locally. Model responses stream into the interface and are synthesized
sentence by sentence.

## Voice input

Microphone capture, voice activity detection, and transcription all run
locally — no account, cloud STT service, or Python runtime involved. VAD uses
`@ricky0123/vad-web` (Silero VAD); transcription uses a quantized
`whisper-tiny.en` served through `@huggingface/transformers`, mirroring the
Kokoro worker's own lazy-load-and-cache pattern. Both models download once on
first mic use, not at launch, so they don't compete with Kokoro's own
first-run download.

Electron only grants microphone access (never camera) to the app's own
renderer — see `electron/security.cjs`'s `isAllowedMicPermission` and its
tests. Hands-free mode (default) keeps the mic open and lets you interrupt
the character mid-sentence by speaking; push-to-talk is an opt-in mode with
no barge-in — hold the primary button or Space bar to capture one utterance.
