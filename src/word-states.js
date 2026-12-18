// Word states (new, learning, known, ignored) and the i+1 recommendation, from the learner's own flashcards.
//
// A word is:
// - ignored or known when the learner said so (one click on the word card);
// - learning while it has a flashcard whose interval is under 21 days, known once it reaches 21 (a lapse brings it
//   back to learning by itself);
// - known when it is among the N most common words of the language and the learner said they know that many;
// - new otherwise.
// A new word is recommended (i+1) only when it is common enough to be worth learning now and does not look like a
// name: everything else the learner does not know stays unmarked, so the screen is never all red.
//
// Frequency comes from subtitles (OpenSubtitles 2018, hermitdave/FrequencyWords, CC BY-SA 4.0): the words people say
// in films and series, which is what the learner meets here.

export const KNOWN_DAYS = 21;
export const FREQUENCY_LIMIT = 50000;
export const DEFAULT_RECOMMEND_TOP = 8000;
// Until the learner says otherwise: the 1,000 most common words (pronouns, articles, "go", "want"…) count as known,
// or nearly every word of a subtitle would be marked.
export const DEFAULT_KNOWN_TOP = 1000;

/** FrequencyWords folder for a language (Google translate codes: pt-BR, zh-CN, iw…), or '' when it has none. */
export function frequencyCode(iso) {
  const code = String(iso || '').toLowerCase();
  const base = code.split('-')[0];
  if (code === 'pt-br') return 'pt_br';
  if (code === 'zh-cn' || code === 'zh') return 'zh_cn';
  if (code === 'zh-tw') return 'zh_tw';
  if (base === 'iw') return 'he';
  if (base === 'nb') return 'no';
  if (base === 'ja' || base === 'ko' || base === 'th') return ''; // no word list there (written without spaces)
  return base;
}

export function frequencyUrl(iso) {
  const code = frequencyCode(iso);
  return code ? `https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/${code}/${code}_50k.txt` : '';
}

/** "word count" lines, most frequent first → the words in that order (lower case, without duplicates). */
export function parseFrequency(text, limit = FREQUENCY_LIMIT) {
  const out = [];
  const seen = new Set();
  for (const line of String(text || '').split('\n')) {
    const word = line.trim().split(/\s+/)[0]?.toLowerCase();
    if (!word || seen.has(word) || !/\p{L}/u.test(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= limit) break;
  }
  return out;
}

/** word → rank (1 = most common). */
export const buildRanks = (words) => new Map(words.map((w, i) => [w, i + 1]));

/**
 * @param {string} word lower case
 * @param {{marks?: Record<string,'known'|'ignored'>, vocab?: Map<string,{interval?: number}>, ranks?: Map<string,number>, knownTop?: number}} ctx
 * @returns {'new'|'learning'|'known'|'ignored'}
 */
export function wordStatus(word, { marks = {}, vocab, ranks, knownTop = 0 } = {}) {
  const mark = marks[word];
  if (mark === 'ignored' || mark === 'known') return mark;
  const card = vocab?.get(word);
  if (card) return (card.interval || 0) >= KNOWN_DAYS ? 'known' : 'learning';
  const rank = ranks?.get(word);
  if (rank && knownTop && rank <= knownTop) return 'known';
  return 'new';
}

const WORD = /[\p{L}\p{M}\p{N}'’-]+/gu;
/** A subtitle token as a word: without a dialogue dash or quote stuck to it ("-Du" → "Du"). */
export const cleanToken = (token) => String(token).replace(/^['’-]+|['’-]+$/g, '');
const isUpper = (s) => s !== s.toLowerCase() && s[0] === s[0].toUpperCase();

const capitalisesNouns = (lang) => ['de', 'lb'].includes(String(lang || '').toLowerCase().split('-')[0]);

/**
 * Whether a subtitle word is probably a name (not vocabulary): capitalised and not in the frequency list; in
 * languages that only capitalise names, also capitalised in the middle of a sentence (German capitalises every noun).
 */
export function looksLikeName(token, { ranks, lang = '', sentenceStart = false } = {}) {
  if (!isUpper(token) || token.length < 2) return false;
  if (ranks && !ranks.has(token.toLowerCase())) return true;
  const base = String(lang).toLowerCase().split('-')[0];
  return base !== 'de' && base !== 'lb' && !sentenceStart;
}

/** A new word worth learning now: common enough (rank within `recommendTop`) and not a name. */
export function isRecommended(token, status, { ranks, recommendTop = DEFAULT_RECOMMEND_TOP, lang, sentenceStart } = {}) {
  if (status !== 'new' || !ranks?.size) return false;
  const rank = ranks.get(token.toLowerCase());
  if (!rank || rank > recommendTop) return false;
  return !looksLikeName(token, { ranks, lang, sentenceStart });
}

/**
 * Where a subtitle line has sound descriptions for the hard of hearing, not speech: "[door creaks]", "(laughs)",
 * also unclosed at the line's end ("[music") and full-width brackets. Their words are not vocabulary of the dialogue,
 * so they count neither as new words nor towards comprehension. Returns [start, end) index ranges.
 */
export function soundCueRanges(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/[\[(（［][^\])）］]*(?:[\])）］]|$)/gu)) out.push([m.index, m.index + m[0].length]);
  return out;
}
export const inSoundCue = (ranges, index) => ranges.some(([a, b]) => index >= a && index < b);

// Languages written without spaces between words: split them the way the overlay does (Intl.Segmenter), or a whole
// clause would count as one word.
const UNSPACED = new Set(['zh', 'ja', 'th', 'lo', 'km', 'my']);
function wordMatches(text, lang) {
  const base = String(lang || '').toLowerCase().split('-')[0];
  if (UNSPACED.has(base) && typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)]
      .filter((s) => s.isWordLike)
      .map((s) => Object.assign([s.segment], { index: s.index }));
  }
  return [...text.matchAll(WORD)];
}

/** The words of a subtitle line, with whether each starts a sentence. */
export function lineWords(text, lang = '') {
  const out = [];
  let start = true;
  let last = 0;
  text = String(text || '');
  const cues = soundCueRanges(text);
  for (const m of wordMatches(text, lang)) {
    if (inSoundCue(cues, m.index)) continue;
    const token = cleanToken(m[0]);
    // A dialogue dash is part of the match ("-Maybe"), so it also opens a sentence.
    if (/[.!?…:¿¡"«»—–-]\s*$/.test(text.slice(last, m.index)) || /^[-–—]/.test(m[0]) || out.length === 0) start = true;
    last = m.index + m[0].length;
    if (!/\p{L}/u.test(token) || /\p{N}/u.test(token)) {
      start = false;
      continue;
    }
    out.push({ token, word: token.toLowerCase(), sentenceStart: start });
    start = false;
  }
  return out;
}

/**
 * How much of an episode the learner already knows (a comprehension score): known words over all words
 * that are not ignored or names, counted every time they are said; and the distinct words recommended to learn.
 */
export function comprehension(texts, ctx = {}) {
  let total = 0;
  let known = 0;
  const toLearn = new Set();
  for (const text of texts) {
    for (const w of lineWords(text, ctx.lang)) {
      const status = wordStatus(w.word, ctx);
      if (status === 'ignored' || looksLikeName(w.token, { ...ctx, sentenceStart: w.sentenceStart })) continue;
      total++;
      if (status === 'known') known++;
      else if (isRecommended(w.token, status, { ...ctx, sentenceStart: w.sentenceStart })) toLearn.add(w.word);
    }
  }
  return { pct: total ? Math.round((known / total) * 100) : null, toLearn: toLearn.size, total };
}

/**
 * The new words of a subtitle line (status "new", not names, distinct, lower case): what the playback modes
 * look at. A line with none is fully understood; a line with exactly one is i+1.
 */
export function lineNewWords(text, ctx = {}) {
  const out = new Set();
  for (const w of lineWords(text, ctx.lang)) {
    if (wordStatus(w.word, ctx) !== 'new') continue;
    if (looksLikeName(w.token, { ...ctx, sentenceStart: w.sentenceStart })) continue;
    out.add(w.word);
  }
  return [...out];
}

/**
 * Old English subtitles ripped from DVDs by OCR write a capital I as a lower-case l: "l was", "lf", "lt's", "l'm".
 * Those are never English words, so they are put back, or every feature would count "l" and "lf" as new words.
 */
export function fixEnglishOcr(text) {
  return String(text || '').replace(/(^|[^\p{L}\p{N}'’])l(?=(?:f|t|s|n|sn['’]t|t['’]s|['’](?:m|ll|ve|d))?(?![\p{L}\p{N}]))/gu, '$1I');
}

/**
 * "Didn't catch it": the words of a line the learner already knows on paper (known or learning) but did not
 * recognise by ear. New words are a vocabulary gap, not a listening one, so they are left out, as are names.
 */
export function earGapWords(text, ctx = {}) {
  const out = new Set();
  for (const w of lineWords(text, ctx.lang)) {
    const status = wordStatus(w.word, ctx);
    if (status !== 'known' && status !== 'learning') continue;
    if (looksLikeName(w.token, { ...ctx, sentenceStart: w.sentenceStart })) continue;
    out.add(w.word);
  }
  return [...out];
}

/** Record a missed line: each word's count goes up (ear: { word: { n, last, line, source } }). */
export function noteEarGaps(ear, words, { line = '', source = '', now = Date.now() } = {}) {
  const next = { ...ear };
  for (const w of words) next[w] = { n: (ear[w]?.n || 0) + 1, last: now, line, source };
  return next;
}

/** i+1 line: exactly one new word, so the line is understandable and teaches one thing. */
export const isIPlusOneLine = (text, ctx = {}) => lineNewWords(text, ctx).length === 1;

/**
 * Prepare the episode (coverage boost): the few words that would raise comprehension the most if learned before
 * watching. Text comprehension climbs steeply between 90% and 98% of known words (Hu & Nation 2000; Nation 2006), so
 * a handful of words said many times is worth more than many said once. Candidates are words still being learned
 * and new words worth learning (i+1 rule); each counts every time it is said.
 * @returns {{pct: number|null, after: number|null, said: number, words: {word: string, token: string, count: number, example: string, status: string}[]}}
 */
export function coverageBoost(texts, ctx = {}, { max = 8, minCount = 2 } = {}) {
  let total = 0;
  let known = 0;
  const found = new Map();
  for (const text of texts) {
    for (const w of lineWords(text, ctx.lang)) {
      const status = wordStatus(w.word, ctx);
      if (status === 'ignored' || looksLikeName(w.token, { ...ctx, sentenceStart: w.sentenceStart })) continue;
      total++;
      if (status === 'known') {
        known++;
        continue;
      }
      const worth = status === 'learning' || isRecommended(w.token, status, { ...ctx, sentenceStart: w.sentenceStart });
      const seen = found.get(w.word);
      const lower = !isUpper(w.token);
      if (seen) {
        seen.count++;
        if (lower && !seen.lower) Object.assign(seen, { lower, token: w.token, example: text });
      } else if (worth) found.set(w.word, { word: w.word, token: w.token, count: 1, example: text, status, lower });
    }
  }
  if (!total) return { pct: null, after: null, said: 0, words: [] };
  const rank = (w) => ctx.ranks?.get(w.word) ?? Infinity;
  const words = [...found.values()]
    // Never written in lower case in the whole episode: a name ("Andy"), whatever the frequency list says.
    .filter((w) => w.count >= minCount && (w.lower || capitalisesNouns(ctx.lang)))
    .sort((a, b) => b.count - a.count || rank(a) - rank(b))
    .slice(0, max);
  const gain = words.reduce((n, w) => n + w.count, 0);
  return { pct: Math.round((known / total) * 100), after: Math.round(((known + gain) / total) * 100), said: gain, words: words.map(({ lower, ...w }) => w) };
}
