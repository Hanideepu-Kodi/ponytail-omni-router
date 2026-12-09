# Ponytail architecture

Ponytail is a desktop app you talk to. It listens, looks at your screen and
your source files if you let it, asks a language model, and answers out loud
with a short spoken reply while an animated character acts it out. It can read
your files but can never change them.

This page explains how the pieces fit together, in four pictures:

1. [System overview](#1-system-overview): every part, and who connects to whom.
2. [The life of one question](#2-the-life-of-one-question): what happens, in order, from your voice to his.
3. [How the character moves](#3-how-the-character-moves): how speech turns into poses, dissolves and moves.
4. [Starting the app, and making the pose art](#4-starting-the-app-and-making-the-pose-art)

In every diagram, arrows point the way data flows, and the colours mean the
same thing:

| Colour | Meaning |
| --- | --- |
| Orange | You (microphone, speakers, screen, project folder) |
| Blue | The window (the renderer: React code in `src/`) |
| Purple | The preload bridge, the only door between the window and the main process |
| Red | The main process (Node.js code in `electron/`) |
| Green | Local servers on your machine (FreeLLMAPI, the voice server) |
| Grey | The cloud (model providers) |

---

## 1. System overview

![System overview: the window, the bridge, the main process, and the local servers](images/1-system-overview.svg)

Ponytail is an [Electron](https://www.electronjs.org/) app, which means it is
split into two processes that can't share memory:

- **The renderer (blue)** is the window you see. It does everything that is
  about sound, text and pictures: it listens through the microphone,
  transcribes your speech, shows the chat, plays the voice and animates the
  character. It is **sandboxed**: it has no Node.js and can't open files. Its
  security policy only lets it connect to its own dev server and to Hugging
  Face, where the speech models (Whisper, Kokoro) download from, pinned to
  exact versions.
- **The main process (red)** is the only part allowed to touch the operating
  system and the network. It takes screenshots, reads project files, and talks
  to the model and voice servers.

The two only talk through the **preload bridge (purple)**, which exposes
exactly seven calls (`getConfig`, `chat`, `cancelChat`, `chooseProject`,
`clearProject`, `voiceHealth`, `synthesize`). None of them can write a file.

### The window's four jobs

| Box | What it does | Code |
| --- | --- | --- |
| Speech in | Hears when you start and stop talking (Silero VAD), turns it into text with Whisper in a background worker, and keeps the live text steady. Talking over Ponytail interrupts him. | `src/stt/`, `src/stt.worker.ts`, `src/transcript/` |
| Conversation | Holds the agent state (idle, listening, thinking, speaking...), sends your question, receives the streamed reply, splits it into the spoken part and the on-screen part, and cuts the spoken part into sentences. | `src/App.tsx`, `src/chat/`, `src/reply/`, `src/speech.ts` |
| Voice out | Turns each sentence into audio, in order, using the voice server. If that's down or slow, it switches to Kokoro, a smaller voice that runs inside the window. Plays sentences back to back. | `src/tts/`, `src/tts.worker.ts`, `src/audio/` |
| Character | Decides when to change pose, which drawing to show, and where he stands. | `src/character/` |

The arrows inside the window show the hand-offs: your **transcript** becomes
the question; the reply's **sentences and gestures** go to Voice out; and when
a sentence's **audio starts**, the Character gets its words and length so it
can move on the beat.

### The main process

- `security.cjs` makes sure only our own window can call in, that the model
  and voice URLs are on your own machine (loopback), and that the only
  permission the window gets is the microphone.
- The **llm:chat handler** (in `main.cjs`) builds each request: it checks the
  messages (`conversation.cjs`), adds the system prompt that sets Ponytail's
  personality and reply format (`persona.cjs`), attaches the screenshot and
  file excerpts to your newest question (`contextMessage.cjs`), and reads the
  reply as it streams in (`stream.cjs`).
- `screenCapture.cjs` takes a screenshot of the display your cursor is on, only
  when "Screen" is on. It stays in memory for one request and is never saved.
- `projectReader.cjs` is the **only** code in the app that touches the file
  system. It lists folders and reads files, and never writes. It skips secrets
  (`.env`, keys, credentials), binaries and dependency folders.
- `voice.cjs` sends one sentence at a time to the voice server and turns the
  WAV it gets back into raw audio samples for the window.

**Read-only is enforced by tests, not just promised.** `readonly.test.cjs`
fails the build if any file other than `projectReader.cjs` uses the file
system, if anything can spawn processes, or if the bridge grows a new call.

### The local servers

- **FreeLLMAPI** (`127.0.0.1:31415`) is a separate app that speaks the OpenAI
  API and routes each request to a provider: Groq's `qwen3.8-27b` for normal
  questions, Google's `gemini-flash-lite` when there's a screenshot. It holds
  the provider API keys, so Ponytail never sees them. Any OpenAI-compatible
  URL on your machine works in its place.
- **The voice server** (`127.0.0.1:31480`, `voice-server/server.py`) runs
  Chatterbox-Turbo on your GPU with a cloned "American" voice. One sentence
  in, one WAV out. It caps how long a sentence's audio can get, so a glitchy
  generation can't ramble for a minute.

Everything except the model providers runs on your machine (after a one-time
download of the speech models). Spoken text can contain code or screen
details, so the voice never leaves it.

---

## 2. The life of one question

![Sequence diagram: you talk, the window transcribes, main builds the request, the model streams back, sentences are spoken and animated](images/2-one-question.svg)

Read it top to bottom; each column is one part from the overview.

1. **You talk.**
2. **The window hears and transcribes.** The voice detector notices you
   started and stopped; Whisper writes it down as you go. The state goes
   *listening*, then *transcribing*.
3. **The window sends the question** through the bridge, with two flags: use
   the screen? use the project folder? The state becomes *thinking* and the
   character shows his think pose.
4. **The main process builds the request.** It checks the messages, then at
   the same time takes the screenshot and reads the files (the folder's file
   list plus the files you named or edited recently). Those are attached to
   your newest question only, so old screenshots are never re-sent. The system
   prompt goes first.
5. **It asks FreeLLMAPI**, choosing the vision model if there's a screenshot.
6. **The answer streams back** in small pieces.
7. **Each piece is passed to the window** as an `llm:chunk` event, with
   everything except the answer text stripped out.
8. **The window splits the answer.** The model replies as
   `<say>spoken words</say><show>optional code or math</show>`. `<show>`
   appears in the chat as formatted Markdown; `<say>` is cut into sentences,
   and each one is handed over **the moment it's complete**, with the
   `[gesture]` cues the model put in it (like `[wave]` or `[shrug]`).
9. **Each sentence is turned into audio**, one at a time, in order.
10. **The audio comes back** as a WAV, then as raw samples.
11. **It plays, and the character acts.** Sentences play back to back. When
    each one starts, the character gets its words, length and gestures (see
    diagram 3). The state is *speaking*.
12. **You hear and see the answer.** When the last sentence ends, the state
    goes back to *idle*.

Steps 9 to 11 overlap: sentence one is already playing while sentence two is
being made, so Ponytail starts talking after the first sentence, not after the
whole reply.

---

## 3. How the character moves

![Character pipeline: sentence timing and agent state feed wordBeats, which feeds the sequencer, which drives the stage's morph, move, snap and boil](images/3-character-pipeline.svg)

The character is a PNGtuber-style puppet: 11 complete drawings, no lip-sync.
His life comes from changing pose on the rhythm of his speech.

**Inputs.** Two things feed it: the moment each sentence starts playing (its
text, the gestures cued in it, and how long its audio is), and the agent state
(thinking shows the think pose, an error shows a shrug, anything else rests on
neutral).

**`wordBeats.ts` decides where the pose changes go.** It gives each word an
equal slice of the sentence's audio and puts a change before a word when:

- it is the first word of the reply, or
- the word before it ended in punctuation (a natural pause), or
- five words have passed since the last change.

Gestures the model cued take the first changes of their sentence. The rest
pick a random pose from nine (every drawing except the wave, which is kept
for hello and goodbye), never repeating one from the last two changes. Changes
are never closer than 450 ms. The worked example in the picture shows where
the changes land in a real reply.

**`useStopMotion.ts` and `poseSequencer.ts` run it.** Each change gets a timer,
counted from when the audio started. At any moment the sequencer knows which
drawing to show: the cued pose if one is playing, otherwise the base pose.
`poseClips.ts` says which files make each pose: the wave and nod are short
loops of two drawings; everything else is one held drawing.

**The stage shows it**, with four kinds of motion:

| When | What you see | Where |
| --- | --- | --- |
| A new pose starts | **Morph:** the new drawing fades in over the old one in 160 ms, instead of a hard cut. | `styles.css` (`morph-in`, `morph-out`) |
| A new pose starts | **Move:** the whole character glides (260 ms) to a new spot, always on the other side of centre, a little up or down, and bigger or smaller, so he seems to step toward or away from you. He goes home to centre when he stops talking. | `placement.ts` |
| The next frame of the same pose (wave, nod) | **Snap:** an instant swap with a one-step squash, which keeps the hand-made stop-motion feel. | `useStopMotion.ts` |
| Always | **Boil:** a tiny stepped wobble, so even a held drawing looks alive. | `styles.css` (`boil`) |

If your system has "reduce motion" turned on, all four are switched off and
poses simply swap.

---

## 4. Starting the app, and making the pose art

![Startup: npm run dev starts the web server, the voice server and the app; FreeLLMAPI runs separately. Art: base drawing, one image per pose, import, in the app, checked by tests](images/4-startup-and-art.svg)

**Starting.** `npm run dev` starts three things at once: the Vite web server
that serves the window's code, the voice server (only if its Python
environment is installed; otherwise it skips quietly), and the Electron app,
which waits for the web server before opening the window. The voice server
takes about 17 seconds to load; until it's ready, the window uses the basic
Kokoro voice and checks again every 5 seconds. FreeLLMAPI is its own app and is
started separately. Settings come from `.env.local` (copy `.env.example`).

**Making pose art.** All 11 drawings came from one base drawing in Gemini,
then one image per pose in the same chat, each on a flat green background.
`npm run poses:import -- <folder>` removes the green, cleans the green fringe
off the outlines, scales each image to 1152 x 1536 and saves it as a
transparent WebP in `assets/character/poses/`. `npm run check` fails if a pose
file is missing, or if the list of gestures the model may use
(`electron/persona.cjs`) and the list the window can show
(`src/reply/gestures.ts`) ever differ. The full art contract is in
[`assets/character/SPRITE.md`](../assets/character/SPRITE.md).

---

## Where to change things

| I want to... | Look in |
| --- | --- |
| Change how Ponytail talks (length, tone, reply format) | `electron/persona.cjs` |
| Use a different model | `.env.local` (`LLM_MODEL`, `LLM_VISION_MODEL`) |
| Change what project files he reads | `electron/projectReader.cjs` |
| Change the voice | `voice-server/` (see its README) |
| Add a gesture | `electron/persona.cjs` and `src/reply/gestures.ts` (keep in sync), a drawing, and `src/character/poseClips.ts` |
| Change how often he changes pose, or which poses he uses while talking | `src/character/wordBeats.ts` |
| Change how far or how big he moves | `src/character/placement.ts` |
| Change the dissolve, glide or stage framing | `src/styles.css` |

Run `npm run check` after any change: it type-checks everything and runs all
the tests, including the read-only and gesture-sync checks.
