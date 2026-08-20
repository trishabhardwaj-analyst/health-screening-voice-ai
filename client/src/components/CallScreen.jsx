import { useEffect, useRef } from "react";
import { useRecorder } from "../hooks/useRecorder.js";

export default function CallScreen({
  turns,
  onSendAudio,
  onEndCall,
  pendingAgentTurn,
  phase,
  connectionError,
}) {
  const { isRecording, micError, start, stop } = useRecorder();
  const logEndRef = useRef(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, pendingAgentTurn]);

  const handlePressStart = async (e) => {
    e.preventDefault();
    if (pendingAgentTurn || phase !== "active") return;
    await start();
  };

  const handlePressEnd = async (e) => {
    e.preventDefault();
    if (!isRecording) return;
    const blob = await stop();
    if (blob && blob.size > 0) onSendAudio(blob);
  };

  return (
    <div className="call-screen">
      <div className="transcript-log" aria-live="polite">
        {turns.map((t, i) => (
          <div key={i} className={`bubble bubble-${t.speaker}${t.degraded ? " degraded" : ""}`}>
            <span className="bubble-label">{t.speaker === "agent" ? "Aria" : "You"}</span>
            <p>{t.text}</p>
          </div>
        ))}
        {pendingAgentTurn && (
          <div className="bubble bubble-agent thinking">
            <span className="bubble-label">Aria</span>
            <p className="thinking-dots">
              <span></span>
              <span></span>
              <span></span>
            </p>
          </div>
        )}
        <div ref={logEndRef} />
      </div>

      {(micError || connectionError) && (
        <div className="inline-error">{micError || connectionError}</div>
      )}

      <div className="call-controls">
        <button
          className={`talk-btn${isRecording ? " recording" : ""}`}
          disabled={pendingAgentTurn || phase !== "active"}
          onMouseDown={handlePressStart}
          onMouseUp={handlePressEnd}
          onMouseLeave={(e) => isRecording && handlePressEnd(e)}
          onTouchStart={handlePressStart}
          onTouchEnd={handlePressEnd}
        >
          <span className="talk-ring" />
          {isRecording ? "Release to send" : "Hold to talk"}
        </button>

        <button
          className="end-btn"
          onClick={onEndCall}
          disabled={phase === "generating_report"}
        >
          {phase === "generating_report" ? "Ending…" : "End Call"}
        </button>
      </div>
    </div>
  );
}
