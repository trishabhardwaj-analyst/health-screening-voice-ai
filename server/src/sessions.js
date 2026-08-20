// In-memory session store. One process, one Map — good enough for a take-home.
// Each session tracks everything needed to keep the conversation coherent
// across turns: the running dialogue, and the structured fields we've
// managed to pin down so far (so the report is never just "read the transcript").

const sessions = new Map();

export const EMPTY_FIELDS = {
  patientName: null,
  chiefComplaint: null,
  duration: null,
  severity: null, // 1-10 or a plain-language description
  associatedSymptoms: [],
  flaggedConcerns: [],
};

export function createSession(id, language) {
  const session = {
    id,
    language, // 'en' | 'hi' — set at call start, can be updated mid-call
    history: [], // [{role: 'user'|'assistant', content: string}]
    collectedFields: { ...EMPTY_FIELDS, associatedSymptoms: [], flaggedConcerns: [] },
    turnCount: 0,
    startedAt: Date.now(),
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id) {
  return sessions.get(id);
}

export function deleteSession(id) {
  sessions.delete(id);
}

export function mergeFields(session, updatedFields = {}) {
  const merged = { ...session.collectedFields };
  for (const [key, value] of Object.entries(updatedFields)) {
    if (value === null || value === undefined || value === "") continue;
    if (Array.isArray(value)) {
      // union, de-duped, so a repeated symptom mention doesn't create dupes
      const set = new Set([...(merged[key] || []), ...value.filter(Boolean)]);
      merged[key] = Array.from(set);
    } else {
      merged[key] = value;
    }
  }
  session.collectedFields = merged;
  return merged;
}
