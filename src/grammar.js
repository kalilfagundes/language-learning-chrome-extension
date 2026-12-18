// Grammar facts for the word card, from English Wiktionary (which covers every language with the same layout):
// - the dictionary form of an inflected word ("Häuser" → Haus, "ging" → gehen, "chevaux" → cheval);
// - for nouns, gender, the article learners memorise with it (der/die/das, le/la, el/la, il/lo/la, o/a, de/het, en/ett)
//   and the plural.

const WIKI = 'https://en.wiktionary.org/api/rest_v1/page';

/** Wiktionary section ids (English language names) for languages whose nouns have gender. */
const SECTION = {
  de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', ca: 'Catalan', ro: 'Romanian',
  sv: 'Swedish', da: 'Danish', nb: 'Norwegian_Bokmål', no: 'Norwegian_Bokmål', pl: 'Polish', cs: 'Czech', sk: 'Slovak',
  ru: 'Russian', uk: 'Ukrainian', el: 'Greek', he: 'Hebrew', ar: 'Arabic', hi: 'Hindi',
};
const GENDER_LABEL = { m: 'masculine', f: 'feminine', n: 'neuter', c: 'common' };

const stripTags = (html) => String(html).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const wiktionaryKey = (iso) => {
  const base = String(iso).split('-')[0];
  return base === 'iw' ? 'he' : base;
};

/** The word an inflected form comes from ("plural of Haus" → "Haus"), or null for a dictionary form. */
export function parseFormOf(definitionJson, iso) {
  for (const entry of definitionJson?.[wiktionaryKey(iso)] || []) {
    for (const d of entry.definitions || []) {
      const m = /form-of-definition-link[\s\S]*?<a\b[^>]*>([\s\S]*?)<\/a>/.exec(d.definition || '');
      if (m) return stripTags(m[1]) || null;
    }
  }
  return null;
}

/** Gender and plural from the first noun headword in a language's section of a Wiktionary page (REST HTML). */
export function parseNounHeadword(html, sectionId) {
  const start = html.indexOf(`id="${sectionId}"`);
  if (start < 0) return null;
  const next = html.indexOf('<h2', start + 1);
  const part = html.slice(start, next < 0 ? undefined : next);
  // Headword lines carry a data-mw attribute that may contain ">", so each one is read from its <strong> on.
  for (const chunk of part.split('class="headword-line"').slice(1)) {
    const body = chunk.slice(chunk.indexOf('<strong'));
    const end = body.indexOf('</p>');
    const line = end < 0 ? body : body.slice(0, end);
    const paren = line.indexOf('(');
    const head = paren < 0 ? line : line.slice(0, paren);
    const g = /class="gender"><abbr[^>]*>([^<]+)<\/abbr>/.exec(head);
    if (!g) continue;
    const plural = /<i>plural<\/i>\s*<b\b[^>]*>([\s\S]*?)<\/b>/.exec(line);
    return { gender: g[1].trim().split(/[-\s]/)[0], plural: plural ? stripTags(plural[1]) : '' };
  }
  return null;
}

const startsWithVowel = (word) => /^[aeiouàâäéèêëíìîïóòôöúùûüh]/i.test(word);

/** The definite (or, for Scandinavian languages, indefinite) article for a noun's gender; '' when the language has none. */
export function articleFor(iso, gender, word = '') {
  const lang = wiktionaryKey(iso);
  switch (lang) {
    case 'de':
      return { m: 'der', f: 'die', n: 'das' }[gender] || '';
    case 'fr':
      if (gender !== 'm' && gender !== 'f') return '';
      return startsWithVowel(word) ? "l'" : gender === 'm' ? 'le' : 'la';
    case 'es':
      return { m: 'el', f: 'la' }[gender] || '';
    case 'ca':
      if (gender !== 'm' && gender !== 'f') return '';
      return /^[aeiouàèéíòóú]/i.test(word) ? "l'" : gender === 'm' ? 'el' : 'la';
    case 'it':
      if (gender === 'f') return /^[aeiouàèéìòù]/i.test(word) ? "l'" : 'la';
      if (gender !== 'm') return '';
      if (/^[aeiouàèéìòù]/i.test(word)) return "l'";
      return /^(s[^aeiou]|z|gn|ps|pn|x|y)/i.test(word) ? 'lo' : 'il';
    case 'pt':
      return { m: 'o', f: 'a' }[gender] || '';
    case 'nl':
      return gender === 'n' ? 'het' : ['m', 'f', 'c'].includes(gender) ? 'de' : '';
    case 'sv':
      return { c: 'en', n: 'ett' }[gender] || '';
    case 'da':
    case 'nb':
    case 'no':
      return { c: 'en', m: 'en', f: 'ei', n: 'et' }[gender] || '';
    default:
      return '';
  }
}

/**
 * Network lookup. `fetchImpl` is injectable for tests and the extension.
 * @returns {Promise<{lemma: string|null, gender: string, genderLabel: string, article: string, plural: string}|null>}
 */
export async function grammarLookup(word, iso, fetchImpl = (...a) => fetch(...a)) {
  const lang = wiktionaryKey(iso);
  const get = (kind, w) =>
    fetchImpl(`${WIKI}/${kind}/${encodeURIComponent(w)}`, { headers: { 'Api-User-Agent': 'language-learning-chrome-extension (browser extension)' } })
      .then((r) => (r.ok ? (kind === 'html' ? r.text() : r.json()) : null))
      .catch(() => null);

  // Subtitles lower-case German nouns at times and capitalise any word starting a line: try the usual spellings.
  const trimmed = String(word).trim();
  const lower = trimmed.toLowerCase();
  const variants = [...new Set([trimmed, lower, lower.charAt(0).toUpperCase() + lower.slice(1)])];
  let found = null;
  let definitions = null;
  for (const v of variants) {
    const json = await get('definition', v);
    if (json?.[lang]?.length) {
      found = v;
      definitions = json;
      break;
    }
  }
  if (!found) return null;

  const lemma = parseFormOf(definitions, lang);
  const result = { lemma: lemma && lemma !== found ? lemma : null, gender: '', genderLabel: '', article: '', plural: '' };
  const isNoun = definitions[lang].some((e) => /noun/i.test(e.partOfSpeech || ''));
  if (isNoun && SECTION[lang]) {
    const head = result.lemma || found;
    const html = await get('html', head);
    const noun = html ? parseNounHeadword(html, SECTION[lang]) : null;
    if (noun) {
      result.gender = noun.gender;
      result.genderLabel = GENDER_LABEL[noun.gender] || noun.gender;
      result.article = articleFor(lang, noun.gender, head);
      result.plural = noun.plural;
    }
  }
  return result;
}

// ---------- separable verbs: "Wann fängt der Film an?" → anfangen; "Hij belt me op" → opbellen ----------
const SEPARABLE_PARTICLES = {
  de: ['ab', 'an', 'auf', 'aus', 'bei', 'ein', 'fest', 'fort', 'her', 'heraus', 'herein', 'hin', 'hinaus', 'los', 'mit', 'nach', 'vor', 'vorbei', 'weg', 'weiter', 'zu', 'zurück', 'zusammen', 'um', 'durch', 'über', 'statt', 'teil', 'kennen', 'fern', 'heim'],
  nl: ['aan', 'af', 'bij', 'door', 'in', 'mee', 'na', 'om', 'op', 'over', 'samen', 'terug', 'toe', 'uit', 'voor', 'weg', 'langs', 'thuis'],
};
const SEPARABLE_NOT_VERBS = {
  de: new Set('ich du er sie es wir ihr man mich dich sich uns euch mir dir ihm ihn ihnen der die das den dem des ein eine einen einem einer kein keine nicht auch noch schon doch ja nein und aber oder dann jetzt heute morgen hier da so sehr mal gern gerne bitte wann wo wie was warum wer'.split(' ')),
  nl: new Set('ik jij je u hij zij ze wij we jullie het de een geen niet ook nog al dan nu vandaag morgen hier daar me mij hem haar ons wanneer waar hoe wat waarom wie'.split(' ')),
};

/** Verb + clause-final particle pairs worth checking for the word under the mouse (pure). */
export function separableCandidates(sentence, word, iso) {
  const lang = wiktionaryKey(iso);
  const particles = SEPARABLE_PARTICLES[lang];
  if (!particles) return [];
  const target = String(word).toLowerCase();
  for (const clause of String(sentence).split(/[.,;:!?…–—"«»„“”()]/)) {
    const tokens = clause.match(/[\p{L}']+/gu) || [];
    const at = tokens.findIndex((t) => t.toLowerCase() === target);
    if (at < 0) continue;
    const last = tokens.length - 1;
    const particle = tokens[last]?.toLowerCase();
    if (last < 1 || !particles.includes(particle)) return [];
    if (at !== last) return [{ verb: tokens[at], particle }];
    // The particle itself: the finite verb is usually second (statements), else first (questions, commands).
    const order = [1, 0, ...tokens.keys()].filter((i, k, a) => i < last && a.indexOf(i) === k);
    return order
      .filter((i) => !SEPARABLE_NOT_VERBS[lang].has(tokens[i].toLowerCase()))
      .slice(0, 3)
      .map((i) => ({ verb: tokens[i], particle }));
  }
  return [];
}

/** The separable verb the word belongs to in this sentence, checked against Wiktionary, or null. */
export async function separableLookup(sentence, word, iso, fetchImpl = (...a) => fetch(...a)) {
  const lang = wiktionaryKey(iso);
  const candidates = separableCandidates(sentence, word, lang);
  if (!candidates.length) return null;
  const definitions = (w) =>
    fetchImpl(`${WIKI}/definition/${encodeURIComponent(w)}`, { headers: { 'Api-User-Agent': 'language-learning-chrome-extension (browser extension)' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => (json?.[lang]?.length ? json : null))
      .catch(() => null);
  for (const { verb, particle } of candidates) {
    let lemma = verb.toLowerCase();
    for (const v of [...new Set([verb, verb.toLowerCase()])]) {
      const json = await definitions(v);
      if (json) {
        lemma = parseFormOf(json, lang) || v.toLowerCase();
        break;
      }
    }
    const infinitive = particle + lemma;
    const json = await definitions(infinitive);
    if (json?.[lang].some((e) => /verb/i.test(e.partOfSpeech || ''))) return { infinitive, verb, particle };
  }
  return null;
}
