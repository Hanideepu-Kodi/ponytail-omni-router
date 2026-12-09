// Must match GESTURES in electron/persona.cjs (enforced by gestures.test.ts).
export const GESTURES = [
  "neutral",
  "point",
  "shrug",
  "think",
  "nod",
  "cross_arms",
  "facepalm",
  "wave",
  "thumbs_up",
  "hands_up",
] as const;

export type Gesture = (typeof GESTURES)[number];

const gestureSet = new Set<string>(GESTURES);

export function isGesture(value: string): value is Gesture {
  return gestureSet.has(value);
}

/**
 * Pulls [gesture] cues out of one spoken sentence. Known cues are returned in
 * order and removed from the text; unknown bracketed words are left for
 * toSpeechText to strip.
 */
export function extractGestures(sentence: string): { text: string; gestures: Gesture[] } {
  const gestures: Gesture[] = [];
  const text = sentence
    .replace(/\[\s*([a-z_ -]+?)\s*\]/gi, (match, name: string) => {
      const key = name.toLowerCase().replace(/[ -]/g, "_");
      if (!isGesture(key)) return match;
      gestures.push(key);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { text, gestures };
}
