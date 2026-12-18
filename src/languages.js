// OpenSubtitles (Stremio) uses ISO 639-2 codes; translators use ISO 639-1 / BCP-47.
export const LANGUAGES = [
  { code: 'eng', iso1: 'en', name: 'English' },
  { code: 'por', iso1: 'pt', name: 'Portuguese' },
  { code: 'pob', iso1: 'pt', name: 'Portuguese (Brazil)' },
  { code: 'spa', iso1: 'es', name: 'Spanish' },
  { code: 'fre', iso1: 'fr', name: 'French' },
  { code: 'ger', iso1: 'de', name: 'German' },
  { code: 'ita', iso1: 'it', name: 'Italian' },
  { code: 'dut', iso1: 'nl', name: 'Dutch' },
  { code: 'rus', iso1: 'ru', name: 'Russian' },
  { code: 'pol', iso1: 'pl', name: 'Polish' },
  { code: 'tur', iso1: 'tr', name: 'Turkish' },
  { code: 'ara', iso1: 'ar', name: 'Arabic' },
  { code: 'heb', iso1: 'iw', name: 'Hebrew' },
  { code: 'hin', iso1: 'hi', name: 'Hindi' },
  { code: 'jpn', iso1: 'ja', name: 'Japanese' },
  { code: 'kor', iso1: 'ko', name: 'Korean' },
  { code: 'chi', iso1: 'zh-CN', name: 'Chinese (Simplified)' },
  { code: 'zht', iso1: 'zh-TW', name: 'Chinese (Traditional)' },
  { code: 'swe', iso1: 'sv', name: 'Swedish' },
  { code: 'nor', iso1: 'no', name: 'Norwegian' },
  { code: 'dan', iso1: 'da', name: 'Danish' },
  { code: 'fin', iso1: 'fi', name: 'Finnish' },
  { code: 'gre', iso1: 'el', name: 'Greek' },
  { code: 'cze', iso1: 'cs', name: 'Czech' },
  { code: 'hun', iso1: 'hu', name: 'Hungarian' },
  { code: 'rum', iso1: 'ro', name: 'Romanian' },
  { code: 'ukr', iso1: 'uk', name: 'Ukrainian' },
  { code: 'vie', iso1: 'vi', name: 'Vietnamese' },
  { code: 'tha', iso1: 'th', name: 'Thai' },
  { code: 'ind', iso1: 'id', name: 'Indonesian' },
];

// OpenSubtitles moved from the bibliographic ISO 639-2 codes (ger, fre…) to the terminology ones (deu, fra…).
// Both name the same language, and a subtitle may carry either.
const ALIASES = { deu: 'ger', fra: 'fre', nld: 'dut', zho: 'chi', ell: 'gre', ces: 'cze', ron: 'rum', nob: 'nor' };
const byCode = new Map(LANGUAGES.map((l) => [l.code, l]));
for (const [alias, code] of Object.entries(ALIASES)) byCode.set(alias, byCode.get(code));

export function translatorCode(code) {
  return byCode.get(code)?.iso1 ?? code;
}

/** Subtitle languages that count as "the language being learned" (pt also accepts pt-BR files, etc.). */
export function matchesLanguage(subLang, learn) {
  if (subLang === learn) return true;
  const a = byCode.get(subLang)?.iso1;
  const b = byCode.get(learn)?.iso1;
  return Boolean(a && b && a.split('-')[0] === b.split('-')[0]);
}
