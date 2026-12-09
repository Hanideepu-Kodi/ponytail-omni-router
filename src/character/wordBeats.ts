// Word-paced posing: while he talks, the drawing changes on the rhythm of the
// speech, like a PNGtuber flipping poses. A change lands after every 5 spoken
// words, or sooner at a punctuation mark (a pause in the speech). Words are
// timed by spreading each sentence's audio length evenly over its words.
import type { Gesture } from "../reply/gestures.ts";

export const WORDS_PER_POSE = 5;

/**
 * Poses used for talking beats: every drawing except the wave, which is kept
 * for hello and goodbye so it never reads as a greeting mid-sentence.
 */
export const TALK_POSES: Gesture[] = [
  "neutral",
  "point",
  "shrug",
  "think",
  "nod",
  "cross_arms",
  "facepalm",
  "thumbs_up",
  "hands_up",
];

/** A talking pose doesn't come back until this many other poses have shown. */
const NO_REPEAT_WITHIN = 2;

/** Shortest gap between two pose changes, so very fast speech doesn't strobe. */
export const MIN_BEAT_GAP_MS = 450;

/** Spacing for cued gestures that don't fit on a beat. */
export const EXTRA_GESTURE_GAP_MS = 900;

/** A word that ends a phrase: trailing punctuation, ignoring closing quotes and brackets. */
const PHRASE_END = /[.,;:!?…–—-]["'”’)\]]*$/u;

export type Beat = {
  atMs: number;
  pose: Gesture;
  /** A talking pose: held until the next beat or the end of speech, not on a timer. */
  talk?: boolean;
};

/** What carries from one sentence to the next within a reply. */
export type BeatCarry = {
  /** Words spoken since the last pose change. */
  sinceChange: number;
  /** The last word spoken ended with punctuation, so the next word starts a new pose. */
  breakPending: boolean;
  lastPose: Gesture;
  /** The most recent poses, newest last, so talking beats don't repeat them. */
  recent: Gesture[];
  /** Nothing spoken yet in this reply: the first word opens on a pose. */
  opening: boolean;
};

export type BeatPlan = { beats: Beat[]; carry: BeatCarry };

export function startCarry(lastPose: Gesture = "neutral"): BeatCarry {
  return { sinceChange: 0, breakPending: false, lastPose, recent: [lastPose], opening: true };
}

/**
 * The spoken words of a sentence, punctuation kept. A bare symbol (a spaced
 * dash) joins the word before it, so its pause still counts.
 */
export function splitWords(text: string) {
  const words: string[] = [];
  for (const token of text.split(/\s+/)) {
    if (!token) continue;
    if (/[\p{L}\p{N}]/u.test(token)) words.push(token);
    else if (words.length) words[words.length - 1] += token;
  }
  return words;
}

/**
 * Plans the pose changes for one sentence.
 * - Cued gestures come first: the first at the sentence start, later ones on the next beats.
 * - The first word of a reply opens on a pose (replacing the thinking pose directly).
 * - A beat falls before a word once 5 words have been spoken since the last change, or
 *   earlier if the previous word ended with punctuation.
 * - Beats without a cued gesture get a random talking pose not shown in the last two
 *   changes, held until the next beat.
 */
export function planWordBeats(input: {
  words: string[];
  durationMs: number;
  gestures: Gesture[];
  carry: BeatCarry;
  every?: number;
  rotation?: Gesture[];
  /** Returns values in [0, 1); injectable for tests. */
  random?: () => number;
}): BeatPlan {
  const { words, durationMs, gestures } = input;
  const every = input.every ?? WORDS_PER_POSE;
  const rotation = input.rotation ?? TALK_POSES;
  const random = input.random ?? Math.random;
  const msPerWord = words.length > 0 ? durationMs / words.length : 0;
  let { sinceChange, breakPending, lastPose, opening } = input.carry;
  let recent = [...input.carry.recent];
  const remember = (pose: Gesture) => {
    lastPose = pose;
    recent = [...recent, pose].slice(-NO_REPEAT_WITHIN);
  };

  const slots: number[] = [];
  const addSlot = (atMs: number) => {
    slots.push(atMs);
    sinceChange = 0;
    breakPending = false;
    opening = false;
  };

  if (gestures.length) addSlot(0);
  words.forEach((word, index) => {
    const due = (sinceChange > 0 && (sinceChange >= every || breakPending)) || (opening && index === 0);
    const atMs = Math.round(index * msPerWord);
    const previous = slots.at(-1);
    if (due && (previous === undefined || atMs - previous >= MIN_BEAT_GAP_MS)) addSlot(atMs);
    sinceChange += 1;
    if (PHRASE_END.test(word)) breakPending = true;
  });

  // More cues than beats (a short sentence with two gestures): play the rest
  // after the last beat, while the sentence is still being spoken.
  while (slots.length < gestures.length) {
    const next = (slots.at(-1) ?? 0) + EXTRA_GESTURE_GAP_MS;
    if (next >= durationMs) break;
    slots.push(next);
  }

  const beats: Beat[] = slots.map((atMs, slot) => {
    if (slot < gestures.length) {
      remember(gestures[slot]);
      return { atMs, pose: lastPose };
    }
    // A random pose that hasn't shown in the last couple of changes.
    const fresh = rotation.filter((pose) => !recent.includes(pose));
    const pool = fresh.length ? fresh : rotation.filter((pose) => pose !== lastPose);
    remember(pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]);
    return { atMs, pose: lastPose, talk: true };
  });

  return { beats, carry: { sinceChange, breakPending, lastPose, recent, opening } };
}
