export type AgentState =
  | "idle"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "error"
  | "offline";

export type VoiceMode = "push-to-talk" | "hands-free";

export const stateLabels: Record<AgentState, string> = {
  idle: "Ready",
  listening: "Listening",
  transcribing: "Transcribing",
  thinking: "Routing model",
  speaking: "Speaking",
  error: "Needs attention",
  offline: "OmniRoute offline",
};

export type ActivitySnapshot = {
  pendingSpeechCount: number;
  pendingSynthesisCount: number;
  activeAudioCount: number;
};

export type SettleFlags = ActivitySnapshot & {
  requestActive: boolean;
  configured: boolean;
  /** Whether hands-free mic capture is currently open — if so, settle to "listening" instead of "idle". */
  micActive: boolean;
};

/**
 * Returns the state to fall back to once nothing is in flight, or null when
 * there is still pending work and the current state should be left alone.
 */
export function settleAgentState(flags: SettleFlags): AgentState | null {
  if (
    flags.requestActive
    || flags.pendingSpeechCount > 0
    || flags.pendingSynthesisCount > 0
    || flags.activeAudioCount > 0
  ) {
    return null;
  }
  if (!flags.configured) return "offline";
  return flags.micActive ? "listening" : "idle";
}
