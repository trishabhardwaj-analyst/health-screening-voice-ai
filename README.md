# Intake Line — Voice Health Screening Call

A web app where a user has a live voice conversation with an AI agent that
conducts a basic health-screening intake call, then generates a structured
report once the call ends.

## What's used

- **Frontend:** React (Vite)
- **Backend:** Node.js, Express, `ws` (WebSocket)
- **STT:** OpenAI Whisper (`whisper-1`)
- **LLM:** OpenAI `gpt-4o-mini` — drives the conversation, extracts structured
  fields turn-by-turn, and generates the final report
- **TTS:** OpenAI TTS (`tts-1`, `alloy` voice)

Everything runs off a single `OPENAI_API_KEY` to keep setup to one credential.

## Setup

Requires Node 18+.

```bash
# 1. Backend
cd server
cp .env.example .env      # then paste your OPENAI_API_KEY into .env
npm install
npm run dev                # starts on http://localhost:8787

# 2. Frontend (in a second terminal)
cd client
cp .env.example .env       # defaults to ws://localhost:8787/call, fine for local dev
npm install
npm run dev                 # starts on http://localhost:5173
```

Open `http://localhost:5173`, allow microphone access, pick English or
Hindi, and hit **Start Call**.

**Using it:** hold the "Hold to talk" button while you speak, release when
you're done with that answer. The AI will process your turn and respond with
voice. When you're finished, hit **End Call** to generate the report.

## Architecture

```
Browser (React)                    Node server                 OpenAI
─────────────────                  ─────────────                ──────
MediaRecorder ── audio blob ──►  WebSocket /call
                                      │
                                      ▼
                                 transcribeAudio() ─────────►  whisper-1
                                      │  transcript
                                      ▼
                                 getTurnResponse() ──────────►  gpt-4o-mini
                                 (history + collectedFields    (returns JSON:
                                  sent as context)              reply + updatedFields)
                                      │  reply text
                                      ▼
                                 synthesizeSpeech() ──────────►  tts-1
                                      │  mp3 (base64)
                                      ▼
◄── {agentText, audioBase64} ──  WebSocket send
Audio element plays reply
```

**Transport:** a single WebSocket connection per call (`/call`), used for
both control messages (`start_call`, `end_call`) and binary audio frames (one
frame per user turn — the assessment explicitly allows this push-to-talk
pattern over full-duplex streaming). Binary in, JSON out.

**Conversation state (the part that matters most):** each session
(`server/src/sessions.js`) tracks two things in parallel:
1. `history` — the raw back-and-forth dialogue, sent to the LLM each turn as
   context so it never repeats itself or forgets what it just asked.
2. `collectedFields` — a structured object (`patientName`, `chiefComplaint`,
   `duration`, `severity`, `associatedSymptoms`, `flaggedConcerns`) that gets
   merged (not overwritten) after every turn.

The LLM call for each turn (`server/src/services/llm.js` +
`server/src/conversation/prompts.js`) is a **single** call that returns both
the next spoken reply *and* the updated structured fields as one JSON object.
The current `collectedFields` snapshot is injected into the system prompt
every turn with an explicit "don't re-ask these" instruction — that's what
keeps a vague answer triggering one natural follow-up instead of the agent
looping back to a question it already has an answer for, and what makes the
final report possible even if the conversation itself was messy or
non-linear.

**Report generation** (`generateReport` in `llm.js`) is a separate call at
end-of-call that takes the full transcript *and* the structured fields and
asks the model for a clinical-style summary — explicitly instructed not to
diagnose, and to mark `completeness` as `partial`/`minimal` honestly rather
than padding out a short call.

## Failure handling

- **Silence / no usable audio:** `stt.js` short-circuits on very small audio
  buffers before even calling Whisper; if Whisper still returns empty text,
  the server sends a `clarify` message ("Sorry, I didn't catch that…") without
  touching conversation history or state — so a silent turn never gets
  "recorded" as an empty answer.
- **LLM call fails mid-conversation:** caught in `index.js`; the server sends
  a spoken fallback ("I hit a technical hiccup — could you repeat that?")
  and does *not* push a broken turn into history, so the conversation can
  recover cleanly on the next turn instead of drifting.
- **TTS fails:** `synthesizeSpeech()` returns `null` instead of throwing; the
  reply still reaches the client as text (and is shown in the transcript) even
  without audio.
- **Report generation fails:** falls back to a report assembled directly from
  whatever `collectedFields` were already gathered, rather than crashing or
  returning nothing.
- **Short/aborted call:** ending the call after 0 or 1 exchanges still
  produces a report — `completeness` is set to `minimal`/`partial` and the
  summary says so plainly instead of inventing detail.
- **Mic permission denied / WebSocket drops:** surfaced as an inline error in
  the call UI rather than a silent failure.

## What I'd improve with more time

- **Real-time streaming instead of push-to-talk turns.** The current flow
  (record → send full turn → transcribe → respond) is simple and reliable
  within the time window, but a production version would stream audio
  continuously and use server-side VAD (e.g. via Deepgram's streaming STT or
  WebRTC + a VAD library) to detect end-of-turn automatically, removing the
  manual hold-to-talk step.
- **Barge-in.** With continuous streaming this becomes straightforward:
  detect user speech while TTS playback is active, stop playback, and treat
  it as an interruption.
- **True Hindi/English auto-switching mid-call** rather than a fixed toggle
  chosen at call start — Whisper already detects language per-turn, so the
  main work is threading that into the TTS voice selection turn-by-turn.
- **Persisting sessions** (currently in-memory, lost on server restart) and
  giving the user a link back to a past call's report.
- **Streaming TTS playback** (start playing audio as it's generated rather
  than waiting for the full clip) to cut perceived latency per turn.
- **Automated tests** around the field-merging logic and the failure-path
  branches in `index.js`, which are currently only exercised manually.
