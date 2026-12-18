import { parseSubtitles, serializeSrt, plainText } from './srt.js';
import { mergeIntoSentences } from './sentences.js';

export const HIGHLIGHT_COLOR = '#ffd54f';

/**
 * Turn a source subtitle file into a learning subtitle track.
 * @param {string} raw  SRT or VTT text in the language being learned
 * @param {object} opts
 * @param {'dual'|'sentences'|'annotated'} opts.mode
 *   dual       original + translation, line by line
 *   sentences  like dual, but fragmented lines are merged into whole sentences first
 *   annotated  original only, saved words highlighted with an inline gloss
 * @param {(texts: string[]) => Promise<string[]>} opts.translate
 * @param {{word: string, translation: string}[]} [opts.vocabulary]  the learner's saved words
 * @param {boolean} [opts.translationFirst]
 */
export async function buildLearningSubtitle(raw, { mode = 'dual', translate, vocabulary = [], translationFirst = false }) {
  let cues = parseSubtitles(raw).map((c) => ({ ...c, text: plainText(c.text) }));
  if (mode === 'sentences') cues = mergeIntoSentences(cues);

  if (mode === 'annotated') {
    return serializeSrt(cues.map((c) => ({ ...c, text: highlight(c.text, vocabulary, true) })));
  }

  const translations = await translate(cues.map((c) => c.text));
  const out = cues.map((c, i) => {
    const original = highlight(c.text, vocabulary, false);
    const translated = `<i>${translations[i] ?? ''}</i>`;
    return { ...c, text: translationFirst ? `${translated}\n${original}` : `${original}\n${translated}` };
  });
  return serializeSrt(out);
}

/** Learning cues as JSON-friendly objects, used by the Learning Player. */
export async function buildTranscript(raw, { mode = 'dual', translate }) {
  let cues = parseSubtitles(raw).map((c) => ({ ...c, text: plainText(c.text) }));
  if (mode === 'sentences') cues = mergeIntoSentences(cues);
  const translations = await translate(cues.map((c) => c.text));
  return cues.map((c, i) => ({ ...c, translation: translations[i] ?? '' }));
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlight(text, vocabulary, withGloss) {
  if (!vocabulary.length) return text;
  // Longest entries first so saved phrases win over the single words inside them.
  const entries = [...vocabulary].filter((v) => v.word).sort((a, b) => b.word.length - a.word.length);
  const byLower = new Map(entries.map((v) => [v.word.toLowerCase(), v]));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${entries.map((v) => escapeRegExp(v.word)).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return text.replace(pattern, (match) => {
    const entry = byLower.get(match.toLowerCase());
    const marked = `<font color="${HIGHLIGHT_COLOR}">${match}</font>`;
    return withGloss && entry?.translation ? `${marked} <i>(${entry.translation})</i>` : marked;
  });
}
