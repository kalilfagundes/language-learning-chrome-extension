// Flashcard types for a saved word: classic (word → meaning), listening (hear the line → understand it)
// and cloze (the line with the word blanked → recall the word).

import { checkAnswer } from './answer-check.js';

const LETTER = /[\p{L}\p{M}\p{N}]/u;

/** The saved word blanked out of its context sentence (first whole-word match, any case), or null. */
export function makeCloze(context, word) {
  const text = String(context || '');
  const target = String(word || '').toLowerCase();
  if (!text || !target) return null;
  const lower = text.toLowerCase();
  for (let i = lower.indexOf(target); i >= 0; i = lower.indexOf(target, i + 1)) {
    const end = i + target.length;
    if ((i > 0 && LETTER.test(text[i - 1])) || (end < text.length && LETTER.test(text[end]))) continue;
    return { before: text.slice(0, i), answer: text.slice(i, end), after: text.slice(end) };
  }
  return null;
}

/**
 * The line a word card shows this time: the saved line and the other lines it was heard in take turns, one per
 * review (a different scene each time helps recognise the word anywhere). Only lines that contain the word count.
 * The original audio clip belongs to the saved line: other lines are read by the voice.
 */
export function rotateContext(card) {
  if (card.isSentence || !card.contexts?.length) return card;
  const lines = [{ text: card.context, source: card.source, main: true }, ...card.contexts].filter((c) => c.text && makeCloze(c.text, card.word));
  if (lines.length < 2) return card;
  const pick = lines[(card.reps || 0) % lines.length];
  if (pick.main) return card;
  const { audioId, ...rest } = card;
  return { ...rest, context: pick.text, source: pick.source || card.source, otherScene: true };
}

/** Card types a saved word can be shown as. */
function kinds(card) {
  const out = ['classic'];
  if (card.audioId || card.context) out.push('listening');
  if (makeCloze(card.context, card.word)) out.push('cloze');
  return out;
}

/**
 * "Say it" cards: the learner sees the meaning and says the word (or the saved sentence) out loud; speech
 * recognition checks it. Right when any of the recogniser's guesses has every word of the answer, in order.
 */
export function saidRight(answer, transcripts) {
  return [].concat(transcripts).some((t) => checkAnswer(answer, t || '').score === 100);
}

/**
 * @param {'classic'|'listening'|'cloze'|'speak'|'mixed'} mode
 * @param {() => number} random
 */
export function cardKind(card, mode, random = Math.random) {
  // Saying it needs a meaning to start from; it is a mode of its own (it needs the microphone), never mixed in.
  if (mode === 'speak') return card.translation ? 'speak' : 'classic';
  const available = kinds(card);
  if (mode === 'mixed') return available[Math.min(available.length - 1, Math.floor(random() * available.length))];
  return available.includes(mode) ? mode : 'classic';
}

/** The saved word (longest first, whole words) to blank out of a saved sentence, or null. */
export function findClozeWord(text, words) {
  const candidates = words.map((w) => w.word).filter(Boolean).sort((a, b) => b.length - a.length);
  return candidates.find((w) => makeCloze(text, w)) || null;
}
