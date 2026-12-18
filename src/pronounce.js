// Pronunciation assessment through a locally run OpenPronounce server
// (https://github.com/OpenPronounce/OpenPronounce, AGPL-3.0, run separately by the learner:
//  `pip install openpronounce[app]` + `uvicorn server:app`, or its Docker image).
// POST /pronunciation with the recording and the sentence → phoneme-level analysis.

/** Languages OpenPronounce can score (only English was validated against human raters). */
export const PRONOUNCE_LANGS = ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl'];
const LANGS = new Set(PRONOUNCE_LANGS);

/** OpenPronounce language code for a learner's language, or null when it is not supported. */
export function pronunciationLang(iso) {
  const base = String(iso || '').split('-')[0].toLowerCase();
  return LANGS.has(base) ? base : null;
}

const round = (x) => (typeof x === 'number' ? Math.round(x) : null);
const joinPhones = (p) => (Array.isArray(p) ? p.join('') : String(p ?? ''));

/**
 * Map the server's analysis to what the shadowing card shows.
 * Word `confidence` is the probability that raters would reject the word, so its score is 1 − confidence.
 */
export function mapPronunciation(json) {
  const scores = json?.scores || null;
  const words = (json?.differences?.words || []).map((w) => {
    const status = w.missing ? 'missing' : w.guessed ? 'unknown' : w.mispronounced ? 'wrong' : 'good';
    return {
      word: w.word,
      status,
      score: status === 'missing' ? 0 : status === 'unknown' ? null : Math.round((1 - (w.confidence ?? 0)) * 100),
      sounds: { expected: joinPhones(w.expected), heard: joinPhones(w.actual) },
      wrongPhones: (w.phones || []).filter((p) => p.heard !== p.expected).map((p) => ({ expected: p.expected, heard: p.heard })),
    };
  });
  const byPosition = new Map((json?.differences?.words || []).map((w) => [w.position, w.word]));
  return {
    score: round(json?.score),
    accuracy: round(scores?.accuracy),
    fluency: round(scores?.fluency),
    prosody: round(scores?.prosodic),
    reliable: json?.reliable !== false,
    reasons: json?.reasons || [],
    heard: json?.transcribe || '',
    words,
    extra: (json?.differences?.extra || []).map((x) => ({ after: byPosition.get(x.after) ?? null, heard: joinPhones(x.heard) })),
  };
}

export function createOpenPronounce({ baseUrl = 'http://localhost:8000', fetchImpl = (...a) => fetch(...a) } = {}) {
  const base = baseUrl.replace(/\/+$/, '');
  return {
    async health() {
      try {
        const res = await fetchImpl(`${base}/health`);
        return res.ok && (await res.json())?.status === 'ok';
      } catch {
        return false;
      }
    },

    /** @param {Blob} audio a browser recording (webm/opus is fine: the server decodes it with ffmpeg) */
    async assess(audio, expectedText, lang) {
      const form = new FormData();
      const ext = /ogg/.test(audio.type) ? 'ogg' : /mp4|m4a/.test(audio.type) ? 'm4a' : /wav/.test(audio.type) ? 'wav' : 'webm';
      form.append('file', audio, `speech.${ext}`);
      form.append('expected_text', expectedText);
      form.append('lang', lang);
      let res;
      try {
        res = await fetchImpl(`${base}/pronunciation`, { method: 'POST', body: form });
      } catch {
        throw new Error(`OpenPronounce server not reachable at ${base}`);
      }
      if (!res.ok) throw new Error(`OpenPronounce server error ${res.status}`);
      return mapPronunciation(await res.json());
    },
  };
}
