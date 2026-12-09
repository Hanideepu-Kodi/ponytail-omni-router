import { takeCompleteSentence } from "../speech";

export type ChatTurnCallbacks = {
  onChunk: (responseSoFar: string) => void;
  onSentence: (sentence: string) => void;
  onError: (message: string) => void;
  onDone: () => void;
};

/**
 * Runs one chat turn against window.desktop.chat, feeding streamed chunks
 * through takeCompleteSentence so completed sentences can be spoken as they
 * arrive mid-stream. Shared by the text form and (once wired) a finalized
 * voice transcript.
 */
export async function runChatTurn(message: string, callbacks: ChatTurnCallbacks) {
  if (!message.trim() || !window.desktop) return;

  let response = "";
  let speechBuffer = "";
  try {
    let streamed = false;
    const answer = await window.desktop.chat(message, (chunk) => {
      streamed = true;
      response += chunk;
      callbacks.onChunk(response);
      speechBuffer += chunk;
      let extracted = takeCompleteSentence(speechBuffer);
      while (extracted.sentence) {
        callbacks.onSentence(extracted.sentence);
        speechBuffer = extracted.rest;
        extracted = takeCompleteSentence(speechBuffer);
      }
    });
    if (!streamed) {
      response = answer;
      callbacks.onChunk(response);
      speechBuffer = answer;
    }
    callbacks.onSentence(speechBuffer);
  } catch (cause) {
    callbacks.onError(cause instanceof Error ? cause.message : "The agent request failed.");
  } finally {
    callbacks.onDone();
  }
}
