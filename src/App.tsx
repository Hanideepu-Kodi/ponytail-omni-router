import { FormEvent, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowClockwise,
  ArrowRight,
  FolderSimple,
  Microphone,
  MicrophoneSlash,
  Monitor,
  NotePencil,
  PlugsConnected,
  SpeakerHigh,
  Stop,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { displaySay, startChatTurn, type ChatMessage } from "./chat/chatClient";
import { useStopMotion } from "./character/useStopMotion";
import { placementTransform } from "./character/placement";
import { ReplyMarkdown } from "./reply/ReplyMarkdown";
import { settleAgentState, stateLabels, type AgentState, type VoiceMode } from "./state/agentState";
import { useSttClient } from "./stt/sttClient";
import { useTtsClient } from "./tts/ttsClient";

type Turn = {
  id: string;
  user: string;
  say: string;
  show: string;
  raw: string;
  status: "streaming" | "done" | "cancelled" | "error";
  error?: string;
  routedVia?: string;
  used?: UsedContext;
};

/** Turns of context sent with each request; older turns stay on screen only. */
const HISTORY_TURNS = 10;
const MAX_ASSISTANT_HISTORY_CHARACTERS = 8_000;

const previewConfig: AppConfig = {
  baseUrl: "Electron IPC required",
  model: "Preview mode",
  configured: false,
  status: "preview",
  statusDetail: "This browser preview cannot reach the model. Run the desktop app with npm run dev.",
};

const connectionLabels: Record<AppConfig["status"], string> = {
  ready: "",
  unreachable: "Router offline",
  unauthorized: "Key rejected",
  misconfigured: "Setup needed",
  preview: "Preview mode",
};

function describeContext(used?: UsedContext) {
  if (!used) return "";
  const parts = [];
  if (used.screen) parts.push("screen");
  if (used.files.length) parts.push(used.files.length <= 3 ? used.files.join(", ") : `${used.files.length} files`);
  return parts.length ? `looked at ${parts.join(" · ")} · ` : "";
}

function buildHistory(turns: Turn[], message: string): ChatMessage[] {
  const history: ChatMessage[] = [];
  for (const turn of turns.filter((t) => t.status === "done" && t.raw).slice(-HISTORY_TURNS)) {
    history.push({ role: "user", content: turn.user });
    history.push({ role: "assistant", content: turn.raw.slice(0, MAX_ASSISTANT_HISTORY_CHARACTERS) });
  }
  history.push({ role: "user", content: message });
  return history;
}

export default function App() {
  const [config, setConfig] = useState<AppConfig>();
  const [agentState, setAgentState] = useState<AgentState>("idle");
  const stopMotion = useStopMotion(agentState);
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState("");
  const [screenOn, setScreenOn] = useState(true);
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const configRef = useRef<AppConfig | undefined>(undefined);
  const requestActiveRef = useRef(false);
  const activeTurnRef = useRef<{ id: string; cancel: () => void } | undefined>(undefined);
  const turnsRef = useRef<Turn[]>(turns);
  turnsRef.current = turns;
  const agentStateRef = useRef<AgentState>(agentState);
  agentStateRef.current = agentState;
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  function computeSettledState(activity: {
    pendingSpeechCount: number;
    pendingSynthesisCount: number;
    activeAudioCount: number;
  }) {
    return settleAgentState({
      ...activity,
      requestActive: requestActiveRef.current,
      configured: Boolean(configRef.current?.configured),
      micActive: stt.isMicActive(),
    });
  }

  function settle(activity = tts.getActivity()) {
    const next = computeSettledState(activity);
    if (next) {
      setAgentState(next);
    }
  }

  const tts = useTtsClient({
    onSpeakingStart: () => setAgentState("speaking"),
    onActivitySettle: (activity) => settle(activity),
    onVoiceErrorChange: (message) => {
      setError(message);
      if (message) setAgentState("error");
    },
    onSentenceAudio: (sentence) => stopMotion.speakSentence(sentence),
  });

  function updateTurn(id: string, patch: Partial<Turn>) {
    setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));
  }

  function stopEverything() {
    activeTurnRef.current?.cancel();
    tts.stop();
  }

  async function runTurn(message: string) {
    const text = message.trim();
    if (!text) return;
    if (activeTurnRef.current) activeTurnRef.current.cancel();
    tts.stop();

    setError("");
    requestActiveRef.current = true;
    setAgentState("thinking");
    tts.resumeAudioContext();

    const history = buildHistory(turnsRef.current, text);
    const turn = startChatTurn(history, { screen: screenOn, project: Boolean(project) }, {
      onUpdate: (reply) => updateTurn(turn.requestId, reply),
      onContext: (used) => updateTurn(turn.requestId, { used }),
      onSentence: (sentence, gestures) => tts.queueSpeech(sentence, gestures),
      onError: (message) => {
        updateTurn(turn.requestId, { status: "error", error: message });
        setError(message);
        setAgentState("error");
        stopMotion.cue(["facepalm"]);
      },
      onDone: (result) => {
        if (result) {
          updateTurn(turn.requestId, {
            raw: result.raw,
            say: displaySay(result.say),
            show: result.show,
            status: result.cancelled ? "cancelled" : "done",
            routedVia: result.routedVia,
            used: result.used,
          });
        }
        if (activeTurnRef.current?.id === turn.requestId) activeTurnRef.current = undefined;
        requestActiveRef.current = false;
        if (agentStateRef.current !== "error") settle();
      },
    });
    activeTurnRef.current = { id: turn.requestId, cancel: turn.cancel };
    setTurns((current) => [...current, { id: turn.requestId, user: text, say: "", show: "", raw: "", status: "streaming" }]);
    await turn.done;
  }

  const stt = useSttClient({
    getAgentState: () => agentStateRef.current,
    onListeningStart: () => setAgentState("listening"),
    onTranscribingStart: () => setAgentState("transcribing"),
    onBargeIn: () => stopEverything(),
    onFinalTranscript: (text) => {
      void runTurn(text);
    },
    onIdle: () => settle(),
    onError: (message) => {
      setError(message);
      setAgentState("error");
    },
  });

  function loadConfig() {
    const getConfig = window.desktop?.getConfig ?? (() => Promise.resolve(previewConfig));
    return getConfig().then((next) => {
      configRef.current = next;
      setConfig(next);
      setProject(next.project ?? null);
      setAgentState(next.configured ? "idle" : "offline");
    });
  }

  useEffect(() => {
    void loadConfig();
    tts.loadVoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  useEffect(() => {
    if (stt.mode !== "push-to-talk") return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== "Space" || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      event.preventDefault();
      void stt.start();
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      void stt.stop();
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [stt.mode, stt]);

  function handleModeChange(mode: VoiceMode) {
    if (stt.micStatus === "active") void stt.stop();
    stt.setMode(mode);
  }

  function handlePrimaryVoiceAction() {
    if (stt.mode === "push-to-talk") return; // press-and-hold handled by pointer/key events
    if (stt.micStatus === "active") {
      void stt.stop();
    } else {
      void stt.start();
    }
  }

  async function askAgent(event: FormEvent) {
    event.preventDefault();
    const message = prompt.trim();
    if (!message || !window.desktop) return;
    setPrompt("");
    await runTurn(message);
  }

  async function chooseProject() {
    if (!window.desktop) return;
    setProject(await window.desktop.chooseProject());
  }

  async function clearProject() {
    if (!window.desktop) return;
    setProject(await window.desktop.clearProject());
  }

  function newChat() {
    stopEverything();
    setTurns([]);
    setError("");
  }

  const connected = Boolean(config?.configured);
  const busy = agentState === "thinking" || agentState === "speaking";
  const micOn = stt.micStatus === "active" || stt.micStatus === "starting";
  const showTranscript = agentState === "listening" || agentState === "transcribing";
  const lastTurn = turns[turns.length - 1];

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">QA companion</p>
          <h1>Ponytail</h1>
        </div>
        <div className="top-actions">
          <div
            className={`connection ${connected ? "connected" : "disconnected"}`}
            title={connected ? config?.baseUrl : config?.statusDetail}
          >
            {connected ? <PlugsConnected size={18} /> : <WarningCircle size={18} />}
            <span>{connected ? config?.model : config ? connectionLabels[config.status] : "Connecting…"}</span>
          </div>
        </div>
      </header>

      <main className="workspace">
        <section
          className={`agent-stage state-${agentState}`}
          aria-labelledby="agent-state"
          data-gesture={stopMotion.pose}
          style={{ "--mic-level": stt.micLevel } as CSSProperties}
        >
          <div className="stage-heading">
            <p className="eyebrow light">Pose: {stopMotion.pose.replace("_", " ")}</p>
            <div className="state-label" id="agent-state" aria-live="polite">
              <span className="state-dot" />
              {stateLabels[agentState]}
            </div>
          </div>

          <div className="character-frame" aria-hidden="true">
            <div className="character-rig">
              <div className="character-shot" style={{ transform: placementTransform(stopMotion.placement) }}>
                <div className="character-stack" ref={stopMotion.popRef} data-morph={Boolean(stopMotion.leaving)}>
                  {stopMotion.files.map((file) => (
                    <img
                      key={file}
                      src={file}
                      alt=""
                      className="character"
                      data-active={file === stopMotion.file}
                      data-leaving={file === stopMotion.leaving && file !== stopMotion.file}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="voice-panel">
            <button
              className="primary-button"
              type="button"
              onPointerDown={stt.mode === "push-to-talk" ? () => void stt.start() : undefined}
              onPointerUp={stt.mode === "push-to-talk" ? () => void stt.stop() : undefined}
              onPointerLeave={stt.mode === "push-to-talk" && micOn ? () => void stt.stop() : undefined}
              onClick={stt.mode === "hands-free" ? handlePrimaryVoiceAction : undefined}
              disabled={stt.micStatus === "starting"}
            >
              {micOn ? <MicrophoneSlash size={24} weight="bold" /> : <Microphone size={24} weight="bold" />}
              {stt.mode === "push-to-talk"
                ? (micOn ? "Listening — release to send" : "Hold to talk")
                : (micOn ? "Stop listening" : "Start speaking")}
            </button>

            <div className="voice-mode-toggle" role="radiogroup" aria-label="Voice mode">
              <button
                type="button"
                role="radio"
                aria-checked={stt.mode === "hands-free"}
                className={stt.mode === "hands-free" ? "active" : ""}
                onClick={() => handleModeChange("hands-free")}
              >
                Hands-free
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={stt.mode === "push-to-talk"}
                className={stt.mode === "push-to-talk" ? "active" : ""}
                onClick={() => handleModeChange("push-to-talk")}
              >
                Push to talk
              </button>
            </div>

            <div className="mic-controls">
              <button
                className="mute-button"
                type="button"
                onClick={stt.toggleMute}
                disabled={stt.micStatus !== "active"}
                aria-label={stt.muted ? "Unmute microphone" : "Mute microphone"}
                title={stt.muted ? "Unmute microphone" : "Mute microphone"}
              >
                {stt.muted ? <MicrophoneSlash size={20} /> : <Microphone size={20} />}
              </button>
              {micOn && !stt.muted && (
                <span className="recording-indicator" aria-live="polite">
                  <span className="recording-dot" aria-hidden="true" />
                  Microphone active
                </span>
              )}
            </div>

            {tts.voiceStatus !== "ready" && (
              <p className="voice-status">
                {tts.voiceStatus === "unloaded" && "Preparing local voice…"}
                {tts.voiceStatus === "loading" && (tts.voiceProgress
                  ? `Loading local voice (${tts.voiceProgress}%)`
                  : tts.voiceDetail || "Loading local voice…")}
                {tts.voiceStatus === "error" && "Local voice failed to load."}
              </p>
            )}
            {tts.voiceStatus === "ready" && (
              <p className="voice-status" data-voice-engine={tts.voiceEngine}>
                {tts.voiceEngine === "local" ? `Voice: ${tts.voiceDetail}` : "Basic voice (start the voice server for the expressive one)"}
              </p>
            )}
            {tts.voiceStatus === "error" && (
              <button className="text-button" type="button" onClick={() => tts.loadVoice()}>
                <SpeakerHigh size={18} />
                Retry local voice
              </button>
            )}
            {tts.voiceStatus === "ready" && !busy && (
              <button
                className="text-button"
                type="button"
                onClick={() => tts.speak(lastTurn?.say || "Hello. The local voice is ready.")}
              >
                <SpeakerHigh size={18} />
                {lastTurn?.say ? "Repeat last answer" : "Preview voice"}
              </button>
            )}
          </div>
        </section>

        <section className="conversation" aria-labelledby="conversation-title">
          <div className="conversation-heading">
            <div>
              <p className="eyebrow">Current session</p>
              <h2 id="conversation-title">Ask Ponytail</h2>
            </div>
            {turns.length > 0 && (
              <button className="text-button" type="button" onClick={newChat}>
                <NotePencil size={18} />
                New chat
              </button>
            )}
          </div>

          {config && !connected && (
            <div className="error-message" role="status">
              <WarningCircle size={20} />
              <span>{config.statusDetail}</span>
              {config.status !== "preview" && (
                <button className="text-button" type="button" onClick={() => void loadConfig()}>
                  <ArrowClockwise size={18} />
                  Retry
                </button>
              )}
            </div>
          )}

          <div className="transcript" aria-live="polite">
            {turns.length === 0 && (
              <p className="muted">Ask about what you're working on. Answers are short; ask for detail when you want it.</p>
            )}
            {turns.map((turn, index) => (
              <article
                key={turn.id}
                className={`turn ${index === turns.length - 1 ? "current" : "past"}`}
                aria-busy={turn.status === "streaming"}
              >
                <p className="turn-user">{turn.user}</p>
                {turn.say && <p className="turn-say">{turn.say}</p>}
                {turn.show && <ReplyMarkdown markdown={turn.show} />}
                {turn.status === "streaming" && !turn.say && !turn.show && (
                  <p className="muted">Thinking…</p>
                )}
                {turn.status === "cancelled" && <p className="muted">Stopped.</p>}
                {turn.status === "error" && <p className="turn-error">{turn.error}</p>}
                {(turn.used || turn.routedVia) && (
                  <p className="turn-meta">
                    {describeContext(turn.used)}
                    {turn.routedVia && `via ${turn.routedVia}`}
                  </p>
                )}
              </article>
            ))}
            <div ref={transcriptEndRef} />
          </div>

          {showTranscript && (
            <div className="transcript-preview" aria-live="polite">
              <span className="transcript-stable">{stt.transcript.stable}</span>
              {stt.transcript.unstable && (
                <span className="transcript-unstable">{stt.transcript.unstable}</span>
              )}
              {!stt.transcript.stable && !stt.transcript.unstable && (
                <span className="muted">Listening…</span>
              )}
            </div>
          )}

          {error && agentState === "error" && !turns.some((t) => t.error === error) && (
            <div className="error-message" role="alert">
              <WarningCircle size={20} />
              <span>{error}</span>
            </div>
          )}

          <div className="context-bar" aria-label="What Ponytail can see">
            <button
              type="button"
              className={`context-chip ${screenOn ? "on" : ""}`}
              aria-pressed={screenOn}
              onClick={() => setScreenOn((value) => !value)}
              title={screenOn ? "Ponytail takes a screenshot with each question" : "Ponytail will not look at your screen"}
            >
              <Monitor size={16} weight={screenOn ? "fill" : "regular"} />
              {screenOn ? "Sees screen" : "Screen off"}
            </button>
            {project ? (
              <span className="context-chip on" title={project.root}>
                <FolderSimple size={16} weight="fill" />
                Reads {project.name}
                <button type="button" className="chip-clear" onClick={() => void clearProject()} aria-label="Stop reading this project">
                  <X size={12} weight="bold" />
                </button>
              </span>
            ) : (
              <button type="button" className="context-chip" onClick={() => void chooseProject()} disabled={!window.desktop}>
                <FolderSimple size={16} />
                Choose project folder
              </button>
            )}
            <span className="context-note">Read-only: Ponytail never changes your files.</span>
          </div>

          <form className="prompt-form" onSubmit={askAgent}>
            <label htmlFor="prompt">Message</label>
            <div className="prompt-row">
              <textarea
                id="prompt"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Ask about your code, a test, or what's on screen…"
                rows={2}
              />
              {busy ? (
                <button className="send-button" type="button" onClick={stopEverything}>
                  <Stop size={22} weight="bold" />
                  <span>Stop</span>
                </button>
              ) : (
                <button className="send-button" type="submit" disabled={!prompt.trim() || !connected}>
                  <ArrowRight size={22} weight="bold" />
                  <span>Ask</span>
                </button>
              )}
            </div>
          </form>

          <footer className="session-meta">
            <span>{config?.baseUrl ?? "Loading endpoint…"}</span>
            <span>{config?.model ?? "Loading model…"}</span>
          </footer>
        </section>
      </main>
    </div>
  );
}
