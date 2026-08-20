import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

/**
 * Gemini TTS returns raw PCM audio.
 * This function wraps the PCM data inside a WAV container
 * so the browser can play it directly.
 */

function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);

  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);

  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);

  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

export async function synthesizeSpeech(text) {
  if (!text || !text.trim()) return null;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",

      contents: [
        {
          parts: [
            {
              text: `Speak naturally and clearly as a friendly health screening assistant. Say exactly this:

${text}`,
            },
          ],
        },
      ],

      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: "Kore",
            },
          },
        },
      },
    });

    const audioData =
      response.candidates?.[0]?.content?.parts?.find(
        (part) => part.inlineData
      )?.inlineData?.data;

    if (!audioData) {
      throw new Error("Gemini returned no audio");
    }

    const pcmBuffer = Buffer.from(audioData, "base64");
    const wavBuffer = pcmToWav(pcmBuffer);

    return {
      base64: wavBuffer.toString("base64"),
      mimeType: "audio/wav",
    };
  } catch (err) {
    console.error("[tts] Gemini synthesis failed:", err.message);
    return null;
  }
}