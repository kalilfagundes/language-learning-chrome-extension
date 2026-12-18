// End-of-episode quiz: a few multiple-choice questions on the words of the episode the learner saved or should learn
// next (i+1), offered after a show. Plain functions: the extension build concatenates this into the
// overlay, which picks the words (it knows the word states) and draws the questions.
//
// Three kinds of question, in turn:
// - meaning: the word (and the line it was said in) → pick its translation;
// - cloze:   the line with the word blanked out → pick the missing word;
// - listen:  the word is spoken → pick how it is written.
// Wrong options come from the other words of the same episode, so they are plausible and in the same language.

export const QUIZ_KINDS = ['meaning', 'cloze', 'listen'];
export const BLANK = '_____';

const norm = (s) => String(s || '').trim().toLowerCase();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The line with every whole-word occurrence of `word` blanked out, or null when the word is not in it. */
export function blankWord(line, word) {
  if (!line || !word) return null;
  const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escapeRe(word)}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
  if (!re.test(line)) return null;
  re.lastIndex = 0;
  return line.replace(re, BLANK);
}

function shuffle(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Up to `n` values from `pool`, none equal to `answer` (case-insensitive) and no two alike. */
function distractors(pool, answer, n, random) {
  const seen = new Set([norm(answer)]);
  const out = [];
  for (const v of shuffle(pool, random)) {
    const k = norm(v);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length === n) break;
  }
  return out;
}

/**
 * @param {Array<{word: string, translation?: string, example?: string}>} targets words to ask about, most important first
 * @param {Array<{word: string, translation?: string}>} pool every word of the episode (for wrong options)
 * @param {{count?: number, options?: number, random?: () => number}} [opts]
 * @returns {Array<{kind: 'meaning'|'cloze'|'listen', word: string, translation: string, example: string, prompt: string, answer: string, options: string[]}>}
 */
export function buildQuiz(targets, pool, { count = 8, options = 4, random = Math.random } = {}) {
  const translations = pool.map((w) => w.translation).filter(Boolean);
  const words = pool.map((w) => w.word).filter(Boolean);
  const questions = [];
  const asked = new Set();
  for (const t of targets) {
    if (questions.length >= count) break;
    const word = String(t.word || '').trim();
    const translation = String(t.translation || '').trim();
    if (!word || asked.has(norm(word))) continue;
    // A translation equal to the word teaches nothing (names, cognates the translator left as they were).
    const hasMeaning = translation && norm(translation) !== norm(word);
    const cloze = blankWord(t.example, word);
    // Rotate kinds; fall back to whatever this word supports.
    const preferred = QUIZ_KINDS[questions.length % QUIZ_KINDS.length];
    const order = [preferred, ...QUIZ_KINDS.filter((k) => k !== preferred)];
    for (const kind of order) {
      if (kind === 'meaning' && !hasMeaning) continue;
      if (kind === 'cloze' && !cloze) continue;
      const answer = kind === 'meaning' ? translation : word;
      const wrong = distractors(kind === 'meaning' ? translations : words, answer, options - 1, random);
      if (wrong.length < options - 1) continue;
      questions.push({
        kind,
        word,
        translation: hasMeaning ? translation : '',
        example: t.example || '',
        prompt: kind === 'cloze' ? cloze : kind === 'meaning' ? word : '',
        answer,
        options: shuffle([answer, ...wrong], random),
      });
      asked.add(norm(word));
      break;
    }
  }
  return questions;
}

/** Whether the chosen option is the right one (case and surrounding spaces do not matter). */
export const isRightAnswer = (question, choice) => norm(choice) === norm(question.answer);

/** The quiz summary: right answers, and the words missed (each once), in the order they were asked. */
export function quizScore(questions, choices) {
  let right = 0;
  const missed = [];
  questions.forEach((q, i) => {
    if (isRightAnswer(q, choices[i])) right++;
    else if (!missed.some((m) => norm(m.word) === norm(q.word))) missed.push({ word: q.word, translation: q.translation, example: q.example });
  });
  return { right, total: questions.length, missed };
}
