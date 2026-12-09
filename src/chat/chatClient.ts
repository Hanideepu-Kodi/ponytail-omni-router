import { extractGestures, type Gesture } from "../reply/gestures";
import { finalizeReply, parseReply } from "../reply/protocol";
import { splitSpeechText, takeCompleteSentence } from "../speech";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type ChatTurnResult = {
  /** Exact model output, kept in history so the model sees its own format. */
  raw: string;
  say: string;
  show: string;
  cancelled: boolean;
  routedVia: string;
  used: UsedContext;
};

export type ChatTurnCallbacks = {
  /** Display text so far: spoken line (gesture cues removed) and Markdown detail. */
  onUpdate: (reply: { say: string; show: string }) => void;
  /** One speakable sentence, released as soon as it is complete. */
  onSentence: (sentence: string, gestures: Gesture[]) => void;
  onError: (message: string) => void;
  /** What context (screen, files) was attached, reported before the reply streams. */
  onContext?: (used: UsedContext) => void;
  onDone: (result: ChatTurnResult | undefined) => void;
};

export function displaySay(say: string) {
  return extractGestures(say).text;
}

/**
 * Runs one chat turn. Only the <say> part is spoken; sentences are released
 * while the stream is still arriving so speech starts before the reply ends.
 */
export function startChatTurn(
  messages: ChatMessage[],
  context: { screen: boolean; project: boolean },
  callbacks: ChatTurnCallbacks,
) {
  const requestId = crypto.randomUUID();
  let raw = "";
  let consumed = 0;
  let buffer = "";
  let flushed = false;

  function releaseSentences(final: boolean) {
    let next = takeCompleteSentence(buffer);
    while (next.raw) {
      const { gestures } = extractGestures(next.raw);
      callbacks.onSentence(next.sentence, gestures);
      buffer = next.rest;
      next = takeCompleteSentence(buffer);
    }
    if (final && buffer.trim()) {
      const { gestures } = extractGestures(buffer);
      for (const sentence of splitSpeechText(buffer)) callbacks.onSentence(sentence, gestures.splice(0));
      buffer = "";
    }
  }

  function onChunk(delta: string) {
    raw += delta;
    const parsed = parseReply(raw);
    if (!parsed.tagged) return;
    if (parsed.say.length > consumed) {
      buffer += parsed.say.slice(consumed);
      consumed = parsed.say.length;
    }
    if (!flushed) {
      releaseSentences(parsed.sayComplete);
      if (parsed.sayComplete) flushed = true;
    }
    callbacks.onUpdate({ say: displaySay(parsed.say), show: parsed.show });
  }

  const done = (async () => {
    if (!window.desktop) {
      callbacks.onError("Run the desktop app to talk to the model.");
      callbacks.onDone(undefined);
      return;
    }
    try {
      const response = await window.desktop.chat(requestId, messages, context, onChunk, callbacks.onContext);
      raw = response.content || raw;
      const parsed = parseReply(raw);
      const final = finalizeReply(raw);
      if (!response.cancelled && !flushed) {
        if (parsed.tagged) {
          releaseSentences(true);
        } else {
          buffer = final.say;
          releaseSentences(true);
        }
      }
      callbacks.onUpdate({ say: displaySay(final.say), show: final.show });
      callbacks.onDone({ raw, ...final, cancelled: response.cancelled, routedVia: response.routedVia ?? "", used: response.used ?? { screen: false, files: [] } });
    } catch (cause) {
      callbacks.onError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "The agent request failed.");
      callbacks.onDone(undefined);
    }
  })();

  return {
    requestId,
    done,
    cancel: () => window.desktop?.cancelChat(requestId),
  };
}
