export function toSpeechText(value: string) {
  return value
    .replace(/```[\s\S]*?```/g, " Code example omitted. ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+] |\d+[.)] )/gm, "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[{}<>|*_~]/g, " ")
    .replace(/(?<!\p{L})["'“”‘’]|["'“”‘’](?!\p{L})/gu, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function takeCompleteSentence(value: string) {
  const boundary = /[.!?]+(?:["”')\]]*)\s+/.exec(value);
  if (!boundary) return { sentence: "", rest: value };
  const end = (boundary.index ?? 0) + boundary[0].length;
  return { sentence: toSpeechText(value.slice(0, end)), rest: value.slice(end) };
}

export function splitSpeechText(value: string) {
  return value
    .split(/(?<=[.!?])\s+/)
    .map(toSpeechText)
    .filter(Boolean);
}
