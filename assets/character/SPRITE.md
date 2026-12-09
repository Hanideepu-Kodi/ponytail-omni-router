# Character: stop-motion pose contract

Ponytail is animated like a PNGtuber or paper stop-motion puppet: each pose is
a complete drawing, swapped instantly. Nothing is tweened, there is no lip-sync,
and the mouth never moves to the audio. Life comes from three things:

1. **Pose swaps** cued by the reply (`[point]`, `[shrug]`, ...) at the moment the
   sentence's audio starts.
2. **Short drawn loops** for gestures that move (wave = 2 drawings, nod = 2).
3. **Boil**: the whole rig wobbles a fraction of a pixel, held for a few frames
   at a time, so even a held drawing feels hand-made. Every pose change also
   lands with a one-step squash. Both are off under reduced motion.

## Identity (unchanged)

`canonical-master.png` is the source of truth for the character: a stocky,
calm office professional with swept dark hair, light stubble, a blue-gray
rolled-sleeve shirt, black belt with a small silver buckle, navy trousers and
black shoes, drawn in clean 2D with restrained shading. Every pose must be
recognisably the same man in the same outfit. `expressions.png` and
`turnaround.png` are reference for faces and angles.

## Pose files

Runtime drawings live in `poses/` as `<pose>_<frame>.webp`:

| Pose | Frames | Meaning | Used when |
| --- | --- | --- | --- |
| `neutral` | 1 | relaxed, arms down | idle, listening, speaking between cues |
| `think` | 1 | hand to chin/chest, head tilted | waiting for the model, or `[think]` |
| `point` | 1 | pointing toward the conversation (screen right) | "look at line 42" |
| `shrug` | 1 | forearms out, palms up | "could be either", and the error state |
| `nod` | 2 | head down / head up (plays twice) | agreeing |
| `cross_arms` | 1 | arms crossed | skeptical, "hold on" |
| `facepalm` | 1 | hand to forehead | "oh no", an obvious bug, request failed |
| `wave` | 2 | hand up, swaying (plays three times) | hello, goodbye |
| `thumbs_up` | 1 | approval | "that works" |
| `hands_up` | 1 | both hands raised, open palms | "whoa", surprise |

Timing (holds, loops) lives in `src/character/poseClips.ts`; the list of
gestures must match `electron/persona.cjs` and `src/reply/gestures.ts` (a test
checks this, and that every file exists).

### Current art: placeholders

The files in `poses/` are **placeholders**: `tools/make_placeholder_poses.py`
cuts the canonical drawing into a paper puppet (body, head, two forearms) and
poses the pieces. They read clearly but the hands never change shape (no real
thumbs-up or pointing finger). Regenerate them with `npm run poses:placeholder`.

## Replacing a placeholder with real art

Drop a new drawing into `poses/` with the same file name. No code changes.
Each drawing must follow this canvas contract so swaps don't jump:

- **Canvas:** 1024 x 1536, transparent background (WebP with alpha, or PNG
  converted to WebP).
- **Registration:** same scale as `canonical-master.png`. The feet sit on the
  same baseline (bottom of the shoes at y ≈ 1500), the body is horizontally
  centred, and the head top stays at y ≈ 40-60. Overlay the drawing on the
  canonical one at 50% opacity to check: the shoes and belt should line up.
- **Framing:** the app shows the head to the upper thighs, so put the gesture
  (hands, arms, face) above y ≈ 1000.
- **Faces may change** per pose (a wince for facepalm, a grin for thumbs up);
  the mouth is simply closed or relaxed in each drawing.
- **Multi-frame poses** (wave, nod) are separate files that differ only in the
  moving part.

### Generating art with an image model

Image editors such as Gemini (in the Gemini app) can redraw the canonical
character in a new pose while keeping his identity. Give it
`canonical-master.png` and a prompt like:

> Redraw this exact character, same face, hair, stubble, outfit, colours and
> clean 2D anime illustration style, full body, front view, same size and
> position on the canvas, plain flat background. Pose: **[pose description]**.
> Mouth closed. No text, no props.

Pose descriptions:

- `point`: his left arm extended to the right side of the image, index finger
  pointing, other arm relaxed, slight head tilt toward the pointing hand.
- `think`: one hand raised to his chin, eyes glancing up and to the side.
- `shrug`: both forearms out to the sides, palms up, shoulders raised, eyebrows up.
- `cross_arms`: arms folded across his chest, one eyebrow slightly raised.
- `facepalm`: one palm against his forehead, eyes closed, head tipped down.
- `wave_1` / `wave_2`: one hand raised beside his head, palm out; the second
  frame tilts the hand the other way.
- `nod_1`: head tipped down, eyes half closed (`nod_2` is the neutral head).
- `thumbs_up`: one hand in front of his chest giving a thumbs up, small smile.
- `hands_up`: both hands raised to shoulder height, open palms forward, surprised.

Then remove the background (or ask the model for a transparent one), scale and
place it on a 1024 x 1536 canvas against the canonical drawing, and save as
`poses/<name>.webp`. Check every drawing against the identity list above before
it goes in; reject any that change the outfit, hair or build.
