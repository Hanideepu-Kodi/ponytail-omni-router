# Character: stop-motion pose contract

Ponytail is animated like a PNGtuber or paper stop-motion puppet: each pose is
a complete drawing. There is no lip-sync, and the mouth never moves to the
audio. Life comes from these things:

1. **Pose changes** cued by the reply (`[point]`, `[shrug]`, ...) at the moment
   the sentence's audio starts. While he talks, the drawing also changes every
   5 spoken words, or sooner at a punctuation mark, picking at random from
   every pose except the wave (kept for hello/goodbye), never repeating one
   within two changes (`src/character/wordBeats.ts`). A reply opens on a pose
   at its first word, straight from the thinking pose.
2. **Morph and move:** a new pose dissolves in over the old one (160 ms) while
   the whole character glides (260 ms) to a new spot: the other side of
   centre, a little up or down, closer or further (`src/character/placement.ts`).
   When he stops talking he glides home to centre. Frames within one pose
   (the wave and nod loops) stay crisp stop-motion swaps with no move.
3. **Short drawn loops** for gestures that move (wave = 2 drawings, nod = 2).
4. **Boil**: the whole rig wobbles a fraction of a pixel, held for a few frames
   at a time, so even a held drawing feels hand-made. Each frame swap within a
   pose lands with a one-step squash. All motion (boil, squash, morph and
   move) is off under reduced motion.

## Identity

`ponytail-base.jpeg` is the source of truth for the character: a man in his
early forties with a dark brown low ponytail, a short tidy beard and thick
black rectangular glasses, wearing a mustard-yellow cardigan over a charcoal
T-shirt, a black lanyard with a blank white badge, and dark trousers. Bold dark
outlines, flat colours with one shadow tone, chunky readable hands. Framed
front-on from the top of the head to mid-thigh, centred, on a flat green
background. Every pose must be recognisably the same man in the same outfit.

The previous character (and its reference sheets) is kept in `retired/` for
history only; nothing loads it.

## Pose files

Runtime drawings live in `poses/` as `<pose>_<frame>.webp`:

| Pose | Frames | Meaning | Used when |
| --- | --- | --- | --- |
| `neutral` | 1 | relaxed, arms down | idle, listening, speaking between cues |
| `think` | 1 | hand to chin, eyes up | waiting for the model, or `[think]` |
| `point` | 1 | pointing toward the conversation (screen right) | "look at line 42" |
| `shrug` | 1 | forearms out, palms up | "could be either", and the error state |
| `nod` | 2 | `nod_1` head down, then `neutral_1` (plays twice) | agreeing |
| `cross_arms` | 1 | arms folded, eyebrow up | skeptical, "hold on" |
| `facepalm` | 1 | hand on forehead, rueful smile | "oh no", an obvious bug, request failed |
| `wave` | 2 | hand up, tilted two ways (plays three times) | hello, goodbye |
| `thumbs_up` | 1 | approval | "that works" |
| `hands_up` | 1 | both hands raised, open palms | "whoa", surprise |

Timing (holds, loops) lives in `src/character/poseClips.ts`; the list of
gestures must match `electron/persona.cjs` and `src/reply/gestures.ts` (a test
checks this, and that every file exists).

## Canvas contract

Each drawing must follow this so swaps don't jump:

- **Canvas:** 1152 x 1536 (3:4), transparent background, WebP with alpha.
- **Registration:** same scale and position as `ponytail-base.jpeg`. Legs and
  torso stay put; only arms, hands and the face change. The import tool scales
  the whole 3:4 image, so a source that matches the base's framing lines up.
- **Faces may change** per pose; the mouth is closed or relaxed in each drawing.
- **Multi-frame poses** (wave, nod) are separate files that differ only in the
  moving part.

## Making a new pose

1. In Gemini (image mode, 3:4), attach `ponytail-base.jpeg` and ask:

   > Same character as the first image, same art style, same outfit and
   > colours, same framing (top of head to mid-thigh, centred, same size),
   > flat bright green background. Change only the pose: **[pose]**, mouth
   > closed.

   Gemini may refuse wording that sounds like distress (e.g. "palm pressed
   against his forehead"); a lighter phrasing ("a 'd'oh, of course' moment")
   works.
2. Save the result as `<pose>_<frame>.jpeg` in a folder of its own.
3. Run `npm run poses:import -- <folder> --sheet sheet.png`. It keys out the
   green, removes green spill from the outlines, scales to 1152 x 1536 and
   writes `poses/<pose>_<frame>.webp`.
4. Check `sheet.png` against the identity list above; reject any frame that
   changes the outfit, hair, glasses or build.
