import { toSpeechText } from "../speech.ts";

/**
 * The model answers as `<say>spoken line</say><show>optional Markdown</show>`
 * (see electron/persona.cjs). Parsing is done on the whole text received so
 * far, so it works for a stream that is still arriving and for the final reply.
 */
export type ParsedReply = {
  /** Spoken text received so far, gesture cues included. */
  say: string;
  /** True once </say> arrived, so no more spoken text will follow. */
  sayComplete: boolean;
  /** Markdown to display, possibly partial while streaming. */
  show: string;
  /** False when the model ignored the format (no <say> tag yet). */
  tagged: boolean;
};

const PARTIAL_TAG_SUFFIX = /<\/?[a-z]{0,4}$/i;

function stripReasoning(raw: string) {
  // Some routed models emit their chain of thought inline; never speak or show it.
  return raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
}

function section(text: string, tag: string): { body: string; open: boolean; closed: boolean } {
  const start = text.search(new RegExp(`<${tag}>`, "i"));
  if (start < 0) return { body: "", open: false, closed: false };
  const from = start + tag.length + 2;
  const end = text.slice(from).search(new RegExp(`</${tag}>`, "i"));
  if (end < 0) {
    return { body: text.slice(from).replace(PARTIAL_TAG_SUFFIX, ""), open: true, closed: false };
  }
  return { body: text.slice(from, from + end), open: true, closed: true };
}

export function parseReply(raw: string): ParsedReply {
  const text = stripReasoning(raw);
  const say = section(text, "say");
  if (!say.open) return { say: "", sayComplete: false, show: "", tagged: false };
  const show = section(text, "show");
  return { say: say.body.trim(), sayComplete: say.closed, show: show.body.trim(), tagged: true };
}

/**
 * Used once the stream has ended. If the model never used the tags, fall back
 * to displaying everything and speaking only its first two sentences, so the
 * voice never reads out a wall of text, reasoning, or code.
 */
export function finalizeReply(raw: string): { say: string; show: string } {
  const parsed = parseReply(raw);
  if (parsed.tagged) return { say: parsed.say, show: parsed.show };

  const display = stripReasoning(raw).replace(/<\/?(say|show)>/gi, "").trim();
  const prose = display.replace(/```[\s\S]*?```/g, " ");
  const sentences = toSpeechText(prose).split(/(?<=[.!?])\s+/).filter(Boolean);
  return { say: sentences.slice(0, 2).join(" "), show: display };
}
