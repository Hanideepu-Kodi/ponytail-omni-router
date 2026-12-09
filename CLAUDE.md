# AGENTS.md

## Working agreement

- Whatever action you can do yourself, please do yourself. This includes starting apps and verification.
- Complete relevant implementation, setup, and validation work directly instead of asking the user to perform steps that the agent can perform.
- If a user request is too vague to complete without assumptions, question the user immediately until every material ambiguity is resolved and no assumptions remain.
- When the project has runnable checks, run the relevant checks after making changes and report anything that could not be verified.

## UI icons

- Use icons only from the Phosphor Icons library.
- Do not introduce icons from other libraries, custom SVG icon sets, Unicode symbols, or emoji as substitutes for UI icons.

## Project direction

- Ponytail is a voice-first desktop QA companion: it reads the user's screen and source files, infers what they are trying to do, and answers short and human-like (first thought, not essays).
- The app is strictly read-only. It must have no file-writing ability at all; enforce this in code (no write IPC, read-only file access), not only in the prompt.
- The model endpoint is any OpenAI-compatible URL (default: FreeLLMAPI on loopback). Never route through a consumer subscription login or scrape a web chat.
- Replies use `<say>` (spoken, with `[gesture]` cues) and optional `<show>` (Markdown/LaTeX). Keep `electron/persona.cjs` and `src/reply/gestures.ts` in sync.
- Character animation is stop-motion pose swapping (PNGtuber style, reference: JtheFrog). No lip-sync or mouth animation.
