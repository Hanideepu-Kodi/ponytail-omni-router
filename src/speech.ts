/**
 * Safety net for math that slips into spoken text despite the prompt asking
 * for words. Only rewrites patterns that are unambiguous in speech.
 */
export function verbalizeMath(value: string) {
  return value
    .replace(/\$\$?([^$]+)\$\$?/g, "$1")
    .replace(/\\\(|\\\)|\\\[|\\\]/g, " ")
    .replace(/\\sqrt\{([^}]+)\}/g, " square root of $1 ")
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, " $1 over $2 ")
    .replace(/\\(times|cdot)/g, " times ")
    .replace(/\\div/g, " divided by ")
    .replace(/\\(neq|ne)\b/g, " is not equal to ")
    .replace(/\\leq?\b/g, " is less than or equal to ")
    .replace(/\\geq?\b/g, " is greater than or equal to ")
    .replace(/\\approx/g, " is approximately ")
    .replace(/\\pi\b/g, " pi ")
    .replace(/([\p{L}\p{N})])\s*\^\s*\{?2\}?(?!\d)/gu, "$1 squared")
    .replace(/([\p{L}\p{N})])\s*\^\s*\{?3\}?(?!\d)/gu, "$1 cubed")
    .replace(/([\p{L}\p{N})])\s*\^\s*\{?([\p{L}\p{N}]+)\}?/gu, "$1 to the power of $2")
    .replace(/²/g, " squared").replace(/³/g, " cubed")
    .replace(/√\s*/g, " square root of ")
    .replace(/\s*≠\s*/g, " is not equal to ")
    .replace(/\s*≤\s*/g, " is less than or equal to ")
    .replace(/\s*≥\s*/g, " is greater than or equal to ")
    .replace(/\s*≈\s*/g, " is approximately ")
    .replace(/\s*[×✕]\s*/g, " times ")
    .replace(/\s*÷\s*/g, " divided by ")
    .replace(/\s*(?:->|→)\s*/g, " to ")
    .replace(/([\p{L}\p{N})])\s+\*\s+([\p{L}\p{N}(])/gu, "$1 times $2")
    .replace(/(\d)\s*\/\s*(\d)/g, "$1 over $2")
    .replace(/(\d)\s+-\s+(\d)/g, "$1 minus $2")
    .replace(/(\d)\s*%/g, "$1 percent")
    .replace(/\s*\+\s*/g, " plus ")
    .replace(/\s*==?\s*/g, " equals ");
}

export function toSpeechText(value: string) {
  return verbalizeMath(
    value
      .replace(/```[\s\S]*?```/g, " Code example omitted. ")
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s*(?:[-*+] |\d+[.)] )/gm, ""),
  )
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[{}<>|*_~\\^$]/g, " ")
    .replace(/(?<!\p{L})["'“”‘’]|["'“”‘’](?!\p{L})/gu, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits the first complete sentence off a streaming buffer. `raw` keeps
 * gesture cues like [shrug] so the caller can extract them; `sentence` is the
 * cleaned, speakable text.
 */
export function takeCompleteSentence(value: string) {
  const boundary = /[.!?]+(?:["”')\]]*)\s+/.exec(value);
  if (!boundary) return { sentence: "", raw: "", rest: value };
  const end = (boundary.index ?? 0) + boundary[0].length;
  const raw = value.slice(0, end);
  return { sentence: toSpeechText(raw), raw: raw.trim(), rest: value.slice(end) };
}

export function splitSpeechText(value: string) {
  return value
    .split(/(?<=[.!?])\s+/)
    .map(toSpeechText)
    .filter(Boolean);
}
