import { useCallback, useRef, useState } from "react";
import CallScreen from "./components/CallScreen.jsx";
import Report from "./components/Report.jsx";

const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:8787/call";

export default function App() {
  const [phase, setPhase] = useState("idle"); // idle | connecting | active | generating_report | ended
  const [language, setLanguage] = useState("en");
  const [turns, setTurns] = useState([]); // {speaker: 'agent'|'user', text, degraded?}
  const [report, setReport] = useState(null);
  const [connectionError, setConnectionError] = useState(null);
  const [pendingAgentTurn, setPendingAgentTurn] = useState(false);

  const wsRef = useRef(null);
  const audioRef = useRef(null);

  const playAudio = useCallback((base64, mimeType) => {
    if (!base64 || !audioRef.current) return;
    audioRef.current.src = `data:${mimeType};base64,${base64}`;
    audioRef.current.play().catch((e) => console.warn("[audio] autoplay blocked:", e));
  }, []);

  const startCall = useCallback(() => {
    setPhase("connecting");
    setConnectionError(null);
    setTurns([]);
    setReport(null);

    const ws = new WebSocket(WS_URL);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "start_call", language }));
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === "call_started") {
        setPhase("active");
        setTurns([{ speaker: "agent", text: msg.text }]);
        playAudio(msg.audioBase64, msg.audioMimeType);
      }

      if (msg.type === "agent_turn") {
        setPendingAgentTurn(false);
        setTurns((prev) => [
          ...prev,
          { speaker: "user", text: msg.userText },
          { speaker: "agent", text: msg.agentText, degraded: msg.degraded },
        ]);
        playAudio(msg.audioBase64, msg.audioMimeType);
      }

      if (msg.type === "clarify") {
        setPendingAgentTurn(false);
        setTurns((prev) => [...prev, { speaker: "agent", text: msg.text, isClarify: true }]);
        playAudio(msg.audioBase64, msg.audioMimeType);
      }

      if (msg.type === "report") {
        setReport(msg.report);
        setPhase("ended");
      }

      if (msg.type === "error") {
        setPendingAgentTurn(false);
        setConnectionError(msg.message);
      }
    };

    ws.onerror = () => {
      setConnectionError("Connection error — check that the backend server is running.");
    };

    ws.onclose = () => {
      if (phase === "active") {
        setConnectionError("Connection to the server closed unexpectedly.");
      }
    };
  }, [language, playAudio, phase]);

  const sendAudioTurn = useCallback((blob) => {
    setPendingAgentTurn(true);
    blob.arrayBuffer().then((buf) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(buf);
      }
    });
  }, []);

  const endCall = useCallback(() => {
    setPhase("generating_report");
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "end_call" }));
    }
  }, []);

  const resetToIdle = useCallback(() => {
    wsRef.current?.close();
    setPhase("idle");
    setTurns([]);
    setReport(null);
    setConnectionError(null);
  }, []);

  return (
    <div className="app-shell">
      <audio ref={audioRef} style={{ display: "none" }} />
      <header className="app-header">
        <div className="app-header-mark">+</div>
        <div>
          <h1>Intake Line</h1>
          <p>A voice-based health screening call</p>
        </div>
      </header>

      <main className="app-main">
        {phase === "idle" && (
          <div className="idle-card">
            <p className="idle-copy">
              Tap start, allow microphone access, then hold the talk button to speak — release
              when you're done with each answer.
            </p>
            <div className="lang-toggle" role="radiogroup" aria-label="Call language">
              <button
                className={language === "en" ? "lang-btn active" : "lang-btn"}
                onClick={() => setLanguage("en")}
              >
                English
              </button>
              <button
                className={language === "hi" ? "lang-btn active" : "lang-btn"}
                onClick={() => setLanguage("hi")}
              >
                हिंदी
              </button>
            </div>
            <button className="primary-btn" onClick={startCall}>
              Start Call
            </button>
          </div>
        )}

        {phase === "connecting" && <div className="status-line">Connecting…</div>}

        {(phase === "active" || phase === "generating_report") && (
          <CallScreen
            turns={turns}
            onSendAudio={sendAudioTurn}
            onEndCall={endCall}
            pendingAgentTurn={pendingAgentTurn}
            phase={phase}
            connectionError={connectionError}
          />
        )}

        {phase === "ended" && report && <Report report={report} onNewCall={resetToIdle} />}
      </main>
    </div>
  );
}
