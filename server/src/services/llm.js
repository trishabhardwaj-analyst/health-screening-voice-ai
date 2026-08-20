import { GoogleGenAI } from "@google/genai";

import {
  buildTurnSystemPrompt,
  buildGreetingSystemPrompt,
  buildReportSystemPrompt,
} from "../conversation/prompts.js";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const MODEL = "gemini-3.6-flash";

async function callJsonModel(systemPrompt, contents) {
  const response = await ai.models.generateContent({
    model: MODEL,

    contents,

    config: {
      systemInstruction: systemPrompt,
      responseMimeType: "application/json",
    },
  });

  const raw = (response.text || "{}").trim();

  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error("[llm] Invalid JSON returned by Gemini:", raw);
    throw new Error("Gemini returned invalid JSON");
  }
}

/**
 * Opening greeting.
 */
export async function getGreeting(language) {
  const systemPrompt = buildGreetingSystemPrompt(language);

  return callJsonModel(systemPrompt, [
    {
      role: "user",
      parts: [
        {
          text: "Start the health screening call with the appropriate opening greeting.",
        },
      ],
    },
  ]);
}

/**
 * One conversation turn.
 */
export async function getTurnResponse(session, userText) {
  const systemPrompt = buildTurnSystemPrompt(session);

  const contents = [];

  for (const message of session.history || []) {
    contents.push({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    });
  }

  contents.push({
    role: "user",
    parts: [{ text: userText }],
  });

  return callJsonModel(systemPrompt, contents);
}

/**
 * Generate final screening report.
 */
export async function generateReport(session) {
  const transcript = (session.history || [])
    .map(
      (m) =>
        `${m.role === "user" ? "Patient" : "Agent"}: ${m.content}`
    )
    .join("\n");

  const systemPrompt = buildReportSystemPrompt();

  return callJsonModel(systemPrompt, [
    {
      role: "user",
      parts: [
        {
          text: `Transcript:
${transcript || "(no dialogue - call ended immediately)"}

Structured fields:
${JSON.stringify(session.collectedFields || {}, null, 2)}

Generate the final doctor-glanceable screening report.`,
        },
      ],
    },
  ]);
}