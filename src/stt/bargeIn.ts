import type { AgentState, VoiceMode } from "../state/agentState";

/**
 * Decides whether a VAD speech event should interrupt the character mid-
 * sentence. Barge-in only ever fires from "speaking" in hands-free mode, and
 * only on "speech-real-start" — vad-web's own debounced signal that speech
 * has been sustained long enough not to be a misfire (see its
 * `onSpeechRealStart` callback) — rather than the earlier, more trigger-
 * happy "speech-start" event. This leans on vad-web's own tuned
 * misfire-detection window instead of reimplementing a parallel timer, and
 * reduces false self-interrupts from the character's own TTS output
 * bleeding into the mic. Push-to-talk's "barge-in" is just the user holding
 * the button/key again, so it never goes through this VAD-driven path.
 */
export function shouldBargeIn(
  agentState: AgentState,
  mode: VoiceMode,
  vadEvent: "speech-start" | "speech-real-start",
): boolean {
  return mode === "hands-free" && agentState === "speaking" && vadEvent === "speech-real-start";
}
