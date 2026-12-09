import { FormEvent, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  Microphone,
  MicrophoneSlash,
  PlugsConnected,
  SpeakerHigh,
  WarningCircle,
} from "@phosphor-icons/react";
import { runChatTurn } from "./chat/chatClient";
import { settleAgentState, stateLabels, type AgentState, type VoiceMode } from "./state/agentState";
import { useSttClient } from "./stt/sttClient";
import { useTtsClient } from "./tts/ttsClient";

export default function App() {
  const [config, setConfig] = useState<AppConfig>();
  const [agentState, setAgentState] = useState<AgentState>("idle");
  const [prompt, setPrompt] = useState("");
  const [response, setResponse] = useState("");
  const [error, setError] = useState("");
  const configRef = useRef<AppConfig | undefined>(undefined);
  const requestActiveRef = useRef(false);
  const agentStateRef = useRef<AgentState>(agentState);
  agentStateRef.current = agentState;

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

  const tts = useTtsClient({
    onSpeakingStart: () => setAgentState("speaking"),
    onActivitySettle: (activity) => {
      const next = computeSettledState(activity);
      if (next) setAgentState(next);
    },
    onVoiceErrorChange: (message) => {
      setError(message);
      if (message) setAgentState("error");
    },
  });

  async function runTurn(message: string) {
    setError("");
    setResponse("");
    requestActiveRef.current = true;
    setAgentState("thinking");
    tts.resumeAudioContext();

    await runChatTurn(message, {
      onChunk: (soFar) => setResponse(soFar),
      onSentence: (sentence) => tts.queueSpeech(sentence),
      onError: (message) => {
        setError(message);
        setAgentState("error");
      },
      onDone: () => {
        requestActiveRef.current = false;
        const next = computeSettledState(tts.getActivity());
        if (next) setAgentState(next);
      },
    });
  }

  const stt = useSttClient({
    getAgentState: () => agentStateRef.current,
    onListeningStart: () => setAgentState("listening"),
    onTranscribingStart: () => setAgentState("transcribing"),
    onBargeIn: () => tts.stop(),
    onFinalTranscript: (text) => {
      void runTurn(text);
    },
    onIdle: () => {
      const next = computeSettledState(tts.getActivity());
      if (next) setAgentState(next);
    },
    onError: (message) => {
      setError(message);
      setAgentState("error");
    },
  });

  useEffect(() => {
    const loadConfig = window.desktop?.getConfig ?? (() => Promise.resolve({
      baseUrl: "Electron IPC required",
      model: "Preview mode",
      configured: false,
    }));

    loadConfig().then((next) => {
      configRef.current = next;
      setConfig(next);
      setAgentState(next.configured ? "idle" : "offline");
    });
    tts.loadVoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    await runTurn(message);
  }

  const connected = Boolean(config?.configured);
  const micOn = stt.micStatus === "active" || stt.micStatus === "starting";
  const showTranscript = agentState === "listening" || agentState === "transcribing";

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">AI test agent</p>
          <h1>Ponytail</h1>
        </div>
        <div className="top-actions">
          <div className={`connection ${connected ? "connected" : "disconnected"}`}>
            {connected ? <PlugsConnected size={18} /> : <WarningCircle size={18} />}
            <span>{connected ? config?.model : "API key required"}</span>
          </div>
        </div>
      </header>

      <main className="workspace">
        <section
          className={`agent-stage state-${agentState}`}
          aria-labelledby="agent-state"
          style={{ "--mic-level": stt.micLevel } as CSSProperties}
        >
          <div className="stage-heading">
            <p className="eyebrow light">Human animated model</p>
            <div className="state-label" id="agent-state" aria-live="polite">
              <span className="state-dot" />
              {stateLabels[agentState]}
            </div>
          </div>

          <div className="character-frame" aria-hidden="true">
            <div className="character-rig">
              <img src="/character/canonical-master.png" alt="" className="character" />
              <span className="character-mouth-aperture" />
              <img
                src="/character/canonical-master.png"
                alt=""
                className="character character-mouth"
              />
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
            {tts.voiceStatus === "error" && (
              <button className="text-button" type="button" onClick={() => tts.loadVoice()}>
                <SpeakerHigh size={18} />
                Retry local voice
              </button>
            )}
            {tts.voiceStatus === "ready" && agentState !== "speaking" && (
              <button className="text-button" type="button" onClick={() => tts.speak(response || "Hello. The local voice is ready.")}>
                <SpeakerHigh size={18} />
                {response ? "Speak response" : "Preview voice"}
              </button>
            )}
            <p>Kokoro and the local transcriber both run on this device. No account or billing.</p>
          </div>
        </section>

        <section className="conversation" aria-labelledby="conversation-title">
          <div className="conversation-heading">
            <p className="eyebrow">Current session</p>
            <h2 id="conversation-title">Test the agent</h2>
            <p>Speak or type a prompt through OmniRoute. When the local voice is ready, the response is spoken automatically.</p>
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

          <form className="prompt-form" onSubmit={askAgent}>
            <label htmlFor="prompt">Message</label>
            <div className="prompt-row">
              <textarea
                id="prompt"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Ask the agent to explain or test something…"
                rows={3}
              />
              <button className="send-button" type="submit" disabled={!prompt.trim() || agentState === "thinking" || agentState === "speaking"}>
                <ArrowRight size={22} weight="bold" />
                <span>Ask agent</span>
              </button>
            </div>
          </form>

          {error && (
            <div className="error-message" role="alert">
              <WarningCircle size={20} />
              <span>{error}</span>
            </div>
          )}

          <article className="response" aria-live="polite" aria-busy={agentState === "thinking"}>
            <div className="response-title">
              <h3>Response</h3>
            </div>
            {agentState === "thinking" && <p className="muted">Routing your request through OmniRoute…</p>}
            {!response && agentState !== "thinking" && <p className="muted">The agent response will appear here.</p>}
            {response && <p className="response-copy">{response}</p>}
          </article>

          <footer className="session-meta">
            <span>{config?.baseUrl ?? "Loading endpoint…"}</span>
            <span>{config?.model ?? "Loading model…"}</span>
          </footer>
        </section>
      </main>
    </div>
  );
}
