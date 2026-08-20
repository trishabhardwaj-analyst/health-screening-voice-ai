import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const MIN_BYTES_FOR_SPEECH = 3000;

export async function transcribeAudio(audioBuffer, language) {
  if (!audioBuffer || audioBuffer.length < MIN_BYTES_FOR_SPEECH) {
    return { text: "", isLikelySilence: true };
  }

  const prompt =
    language === "hi"
      ? "Transcribe this audio exactly. The speaker may be speaking Hindi or Hinglish. Return only the spoken words, with no explanation."
      : "Transcribe this audio exactly. Return only the spoken words, with no explanation.";

  const response = await ai.models.generateContent({
    model: "gemini-3.6-flash",
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: "audio/webm",
              data: audioBuffer.toString("base64"),
            },
          },
        ],
      },
    ],
  });

  const text = (response.text || "").trim();

  return {
    text,
    isLikelySilence: text.length === 0,
  };
}