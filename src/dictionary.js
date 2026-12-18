// Monolingual dictionary lookups for the word tooltip: senses from Wiktionary (every language)
// and, for English, the phonetic transcription and pronunciation audio from dictionaryapi.dev.

const MAX_SENSES = 4;

function stripHtml(html) {
  return String(html || '')
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '') // TemplateStyles CSS inside definitions
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Wiktionary keys entries by language code: zh-CN → zh, iw (Google's Hebrew) → he. */
function wiktionaryKey(lang) {
  const base = String(lang).split('-')[0];
  return base === 'iw' ? 'he' : base;
}

export function parseWiktionary(json, lang) {
  const entries = json?.[wiktionaryKey(lang)];
  if (!Array.isArray(entries)) return [];
  const senses = [];
  for (const entry of entries) {
    for (const d of entry.definitions || []) {
      const definition = stripHtml(d.definition);
      if (!definition || senses.some((s) => s.definition === definition)) continue;
      const example = stripHtml(d.parsedExamples?.[0]?.example || d.examples?.[0] || '');
      senses.push({ partOfSpeech: entry.partOfSpeech || '', definition, example });
      if (senses.length >= MAX_SENSES) return senses;
    }
  }
  return senses;
}

export function parsePhonetic(json) {
  const entry = Array.isArray(json) ? json[0] : null;
  if (!entry) return { phonetic: '', audio: '' };
  const phonetics = entry.phonetics || [];
  return {
    phonetic: entry.phonetic || phonetics.find((p) => p.text)?.text || '',
    audio: phonetics.find((p) => p.audio)?.audio || '',
  };
}

/** External dictionaries for "look it up elsewhere" links. */
export function externalDictionaries(word, learnIso, nativeIso) {
  const w = encodeURIComponent(word);
  const from = wiktionaryKey(learnIso);
  const to = wiktionaryKey(nativeIso);
  return [
    { name: 'Wiktionary', url: `https://en.wiktionary.org/wiki/${w}` },
    { name: 'Google', url: `https://translate.google.com/?sl=${from}&tl=${to}&text=${w}` },
    { name: 'Reverso', url: `https://context.reverso.net/translation/${from}-${to}/${w}` },
    { name: 'YouGlish', url: `https://youglish.com/pronounce/${w}` },
    ...(from === 'en' ? [{ name: 'Cambridge', url: `https://dictionary.cambridge.org/dictionary/english/${w}` }] : []),
  ];
}

/** Look a word up (network). `fetchImpl` is injectable for tests and the extension. */
export async function lookUp(word, learnIso, fetchImpl = (...a) => fetch(...a)) {
  // Wiktionary titles are case-sensitive: "Haus" is the noun, "haus" only an imperative of "hausen". Look up the word
  // as written, lower-cased and capitalised, and keep the senses in that order.
  const trimmed = String(word).trim();
  const lower = trimmed.toLowerCase();
  const variants = [...new Set([trimmed, lower, lower.charAt(0).toUpperCase() + lower.slice(1)])];
  const key = wiktionaryKey(learnIso);
  const [phon, ...wikis] = await Promise.all([
    key === 'en'
      ? fetchImpl(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(lower)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      : null,
    ...variants.map((v) =>
      fetchImpl(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(v)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ),
  ]);
  const entries = wikis.flatMap((json) => (Array.isArray(json?.[key]) ? json[key] : []));
  return { senses: parseWiktionary({ [key]: entries }, learnIso), ...parsePhonetic(phon) };
}
