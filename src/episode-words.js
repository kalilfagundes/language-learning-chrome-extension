// "Episode vocabulary": the words of a subtitle worth studying, so a learner who watches in the
// native Stremio player can still pick the words they don't know, before or after watching.

import { soundCueRanges, inSoundCue, fixEnglishOcr } from './word-states.js';

const COMMON = {
  en: `a about above after again against all also am an and any are around as at back be because been before being below between both but
    by can could did do does doing done down during each even ever every few for from get gets getting go goes going gone got had has have
    having he her here hers herself him himself his how i if in into is it its itself just know like little look make many may me might
    more most much must my myself need never new no nor not now of off oh ok okay on once one only or other our ours ourselves out over own
    please put really right said same say says see she should so some something still such take tell than that the their theirs them
    themselves then there these they thing things think this those though through time to too two up us very want was way we well were
    what when where which while who whom why will with would yeah yes yet you your yours yourself yourselves come came let mr mrs sir hey
    gonna wanna gotta okay why where good great man men people day days year years back first last long sure told thank thanks maybe`,
  pt: `a o as os um uma uns umas de do da dos das em no na nos nas por para com sem que se não sim e ou mas é são foi era ser estar está
    estou eu você vocês ele ela eles elas nós me te lhe isso isto aquilo esse essa este esta meu minha seu sua nosso nossa muito mais já
    aqui ali lá então como quando onde porque bem tem ter vai vou fazer pode só também tudo nada`,
  es: `a al de del el la los las un una unos unas en por para con sin que se no sí y o pero es son fue era ser estar está estoy yo tú
    usted él ella ellos ellas nosotros me te le lo eso esto ese esa este esta mi mis su sus muy más ya aquí allí entonces como cuando
    donde porque bien tiene tener va voy hacer puede solo también todo nada qué`,
  fr: `a à au aux de du des le la les un une en par pour avec sans que qui se ne pas oui et ou mais est sont était être suis je tu il
    elle nous vous ils elles me te lui ce cette ces mon ma mes son sa ses très plus déjà ici là alors comme quand où parce bien avoir
    fait faire peut aussi tout rien c'est`,
  de: `der die das den dem des ein eine einen einem einer und oder aber nicht ja nein ist sind war sein bin ich du er sie es wir ihr mich
    dich mir dir sich mein dein sehr mehr schon hier da dann wie wann wo weil gut hat haben habe wird kann auch alles nichts zu mit von
    für auf an in im aus`,
};

const commonSets = Object.fromEntries(Object.entries(COMMON).map(([k, v]) => [k, new Set(v.split(/\s+/).filter(Boolean))]));

function words(text, lang) {
  if (typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)].filter((s) => s.isWordLike).map((s) => ({ raw: s.segment, index: s.index }));
  }
  return [...text.matchAll(/[\p{L}\p{M}'’-]+/gu)].map((m) => ({ raw: m[0], index: m.index }));
}

/** True when the word opens the line or a sentence, where capitals say nothing about names. */
function opensSentence(text, index) {
  const before = text.slice(0, index).trim();
  return before === '' || /[.!?…:"“'‘\-–—]$/.test(before) || /^[-–—]$/.test(before);
}

const isCapitalized = (w) => w[0] !== w[0].toLowerCase();

/**
 * @param {{text: string}[]} cues
 * @param {{lang: string, saved?: Set<string>, limit?: number}} opts  lang: ISO 639-1 of the subtitle
 * @returns {{word: string, count: number, example: string}[]}
 */
export function episodeWords(cues, { lang = 'en', saved = new Set(), limit = 200 } = {}) {
  const base = lang.split('-')[0];
  const common = commonSets[base] || new Set();
  const spaced = !['zh', 'ja', 'th'].includes(base);
  const found = new Map();
  for (const original of cues) {
    const cue = base === 'en' ? { ...original, text: fixEnglishOcr(original.text) } : original; // "lf" → "If"
    const sounds = soundCueRanges(cue.text);
    for (const { raw, index } of words(cue.text, lang)) {
      if (inSoundCue(sounds, index)) continue; // "[door creaks]" describes a sound, nobody says it
      const word = raw.toLowerCase();
      if (!/\p{L}/u.test(word)) continue; // numbers
      if (spaced && (word.length < 3 || /['’]/.test(word))) continue; // short words, contractions
      // English words are plain a–z; anything else is a contraction whose apostrophe the file mangled ("donït").
      if (base === 'en' && /[^a-z-]/.test(word)) continue;
      if (common.has(word) || saved.has(word)) continue;
      let entry = found.get(word);
      if (!entry) {
        entry = { word, count: 0, example: cue.text, lowercaseSeen: false, capitalMidSentence: false };
        found.set(word, entry);
      }
      entry.count++;
      if (!isCapitalized(raw)) entry.lowercaseSeen = true;
      else if (!opensSentence(cue.text, index)) entry.capitalMidSentence = true;
    }
  }
  // Names: capitalized even in the middle of a sentence, and never seen in lowercase. German and Luxembourgish
  // capitalise every noun, so there a capital says nothing about names.
  const nounsCapitalised = base === 'de' || base === 'lb';
  const isName = (e) => spaced && !nounsCapitalised && e.capitalMidSentence && !e.lowercaseSeen;
  // Map keeps first-appearance order, and Array#sort is stable, so ties stay in episode order.
  return [...found.values()]
    .filter((e) => !isName(e))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map(({ word, count, example }) => ({ word, count, example }));
}
