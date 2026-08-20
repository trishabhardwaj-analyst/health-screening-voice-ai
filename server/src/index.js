import dotenv from "dotenv";
dotenv.config();
import express from "express";
import cors from "cors";
import http from "http";
import { WebSocketServer } from "ws";
import { v4 as uuidv4 } from "uuid";

import { createSession, getSession, deleteSession, mergeFields } from "./sessions.js";
import { transcribeAudio } from "./services/stt.js";
import { synthesizeSpeech } from "./services/tts.js";
import { getGreeting, getTurnResponse, generateReport } from "./services/llm.js";

const PORT = process.env.PORT || 8787;

if (!process.env.GEMINI_API_KEY) {
  console.warn(
    "\n⚠️ GEMINI_API_KEY is not set. Add your Gemini API key to server/.env\n"
  );
}

const app = express();
app.use(cors());
app.use(express.json());
app.get("/health", (_req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/call" });

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

wss.on("connection", (ws) => {
  const sessionId = uuidv4();
  console.log(`[ws] connected: ${sessionId}`);

  ws.on("message", async (data, isBinary) => {
    try {
      if (isBinary) {
        await handleAudioTurn(ws, sessionId, data);
      } else {
        const msg = JSON.parse(data.toString());
        await handleControlMessage(ws, sessionId, msg);
      }
    } catch (err) {
      console.error("[ws] unhandled error:", err);
      send(ws, {
        type: "error",
        message: "Something went wrong on our end, but the call is still open — please try again.",
      });
    }
  });

  ws.on("close", () => {
    deleteSession(sessionId);
    console.log(`[ws] closed: ${sessionId}`);
  });
});

async function handleControlMessage(ws, sessionId, msg) {
  if (msg.type === "start_call") {
    const language = msg.language === "hi" ? "hi" : "en";
    const session = createSession(sessionId, language);

    let greeting;
    try {
      greeting = await getGreeting(language);
    } catch (err) {
      // LLM failure right at the start: fall back to a canned greeting so the
      // call can still proceed instead of dying before it begins.
      console.error("[llm] greeting failed, using fallback:", err.message);
      greeting = {
        reply:
          language === "hi"
            ? "नमस्ते! मैं आपसे कुछ सेहत से जुड़े सवाल पूछूंगी। सबसे पहले, आपका नाम क्या है?"
            : "Hi there! I'll ask you a few quick questions about how you're feeling. First, what's your name?",
        updatedFields: {},
        readyToWrap: false,
      };
    }

    session.history.push({ role: "assistant", content: greeting.reply });
    mergeFields(session, greeting.updatedFields);

    const audio = await synthesizeSpeech(greeting.reply);
    send(ws, {
      type: "call_started",
      sessionId,
      language,
      text: greeting.reply,
      audioBase64: audio?.base64 || null,
      audioMimeType: audio?.mimeType || null,
    });
    return;
  }

  if (msg.type === "end_call") {
    const session = getSession(sessionId);
    if (!session) {
      send(ws, { type: "report", report: emptyReport("minimal") });
      return;
    }

    let report;
    try {
      report = await generateReport(session);
    } catch (err) {
      console.error("[llm] report generation failed:", err.message);
      // Fall back to a report built straight from whatever structured fields
      // we already had — the call still produces something useful, not a crash.
      report = fallbackReportFromFields(session);
    }

    send(ws, { type: "report", report });
    return;
  }

  if (msg.type === "set_language") {
    const session = getSession(sessionId);
    if (session) session.language = msg.language === "hi" ? "hi" : "en";
    return;
  }
}

async function handleAudioTurn(ws, sessionId, audioBuffer) {
  const session = getSession(sessionId);
  if (!session) {
    send(ws, { type: "error", message: "Call session not found — please start a new call." });
    return;
  }

  // 1) Speech to text, with a cheap silence/no-audio short-circuit.
  let sttResult;
  try {
    sttResult = await transcribeAudio(audioBuffer, session.language);
  } catch (err) {
    console.error("[stt] failed:", err.message);
    send(ws, {
      type: "clarify",
      text: "I couldn't process that audio — could you try again?",
    });
    return;
  }

  if (sttResult.isLikelySilence) {
    const clarifyText =
      session.language === "hi"
        ? "माफ़ कीजिए, मुझे कुछ सुनाई नहीं दिया। क्या आप फिर से बोल सकते हैं?"
        : "Sorry, I didn't catch that — could you say it again?";
    const audio = await synthesizeSpeech(clarifyText);
    send(ws, {
      type: "clarify",
      text: clarifyText,
      audioBase64: audio?.base64 || null,
      audioMimeType: audio?.mimeType || null,
    });
    return; // no history/state change — we never "heard" anything
  }

  session.turnCount += 1;

  // 2) LLM: conversational reply + structured field extraction, one call.
  let turnResult;
  try {
    turnResult = await getTurnResponse(session, sttResult.text);
  } catch (err) {
    console.error("[llm] turn failed:", err.message);
    const fallbackText =
      session.language === "hi"
        ? "माफ़ कीजिए, मुझे एक तकनीकी दिक्कत हुई। क्या आप वह दोबारा कह सकते हैं?"
        : "Sorry, I hit a technical hiccup on my end — could you repeat that?";
    const audio = await synthesizeSpeech(fallbackText);
    send(ws, {
      type: "agent_turn",
      userText: sttResult.text,
      agentText: fallbackText,
      audioBase64: audio?.base64 || null,
      audioMimeType: audio?.mimeType || null,
      degraded: true,
    });
    return; // don't push a broken assistant turn into history
  }

  session.history.push({ role: "user", content: sttResult.text });
  session.history.push({ role: "assistant", content: turnResult.reply });
  mergeFields(session, turnResult.updatedFields);

  // 3) Text to speech (best-effort — reply still lands as text if this fails).
  const audio = await synthesizeSpeech(turnResult.reply);

  send(ws, {
    type: "agent_turn",
    userText: sttResult.text,
    agentText: turnResult.reply,
    audioBase64: audio?.base64 || null,
    audioMimeType: audio?.mimeType || null,
    readyToWrap: !!turnResult.readyToWrap,
    collectedFields: session.collectedFields,
  });
}

function emptyReport(completeness) {
  return {
    patientName: "Not provided",
    chiefComplaint: "Not provided",
    duration: "Not provided",
    severity: "Not provided",
    associatedSymptoms: [],
    flaggedConcerns: [],
    summary: "The call ended before any information was collected.",
    completeness,
  };
}

function fallbackReportFromFields(session) {
  const f = session.collectedFields;
  const hasAny = f.patientName || f.chiefComplaint || f.duration || f.severity;
  return {
    patientName: f.patientName || "Not provided",
    chiefComplaint: f.chiefComplaint || "Not provided",
    duration: f.duration || "Not provided",
    severity: f.severity || "Not provided",
    associatedSymptoms: f.associatedSymptoms || [],
    flaggedConcerns: f.flaggedConcerns || [],
    summary: hasAny
      ? "Report generation had a technical issue; this summary reflects the raw fields collected during the call."
      : "The call ended before enough information was collected to summarize.",
    completeness: hasAny ? "partial" : "minimal",
  };
}

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}  (WebSocket at /call)`);
});
