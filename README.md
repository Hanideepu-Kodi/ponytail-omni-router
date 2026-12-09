# ponytail-omni-router
An AI Test Agent desktop application powered by OmniRouter.

## Local OmniRoute

Development uses the local OmniRoute endpoint at `http://127.0.0.1:20128/v1`.
The validated default model is `ddgw/gpt-5.4-mini`, served anonymously through
DuckDuckGo AI Chat. It requires no provider account, payment method, credits, or
billing setup.

Copy `.env.example` to an ignored `.env.local` file when overriding the local
endpoint or model. A key is optional for a loopback-only OmniRoute server. Any
remote endpoint requires `OMNIROUTE_API_KEY`; never commit that key.

## Character sprite

The approved character source, expression references, and consistency contract
live in [`assets/character`](assets/character/SPRITE.md). Runtime animation must
reuse the locked canonical body rather than generating or swapping independent
full-character images for each state.

## Run the app

Start OmniRoute on loopback so the unauthenticated local endpoint is not exposed
to the network:

```sh
OMNIROUTE_SERVER_HOST=127.0.0.1 omniroute serve --daemon --no-open
```

Then install and start the Electron app:

```sh
npm install
npm run dev
```

The free quantized Kokoro model prepares automatically at launch and remains
cached after its first download. The app uses the `am_fenrir` voice and performs
synthesis locally. Model responses stream into the interface and are synthesized
sentence by sentence after display-only Markdown is removed.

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
