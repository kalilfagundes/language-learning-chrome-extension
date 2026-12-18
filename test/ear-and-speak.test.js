import test from 'node:test';
import assert from 'node:assert/strict';
import { earGapWords, noteEarGaps, buildRanks } from '../src/word-states.js';
import { saidRight, cardKind } from '../src/cards.js';

const ranks = buildRanks(['i', 'the', 'was', 'it', 'very', 'bitter', 'coffee', 'tom']);
const ctx = { ranks, knownTop: 5, vocab: new Map([['bitter', { interval: 2 }]]), lang: 'en' };

test("didn't catch it: known and learning words of the line, not new words or names", () => {
  assert.deepEqual(earGapWords('It was very bitter coffee, Tom.', ctx), ['it', 'was', 'very', 'bitter']);
});

test('each missed line adds one to the word count and keeps the latest line', () => {
  let ear = noteEarGaps({}, ['bitter', 'very'], { line: 'a', source: 'Film', now: 1 });
  ear = noteEarGaps(ear, ['bitter'], { line: 'b', source: 'Film', now: 2 });
  assert.deepEqual(ear.bitter, { n: 2, last: 2, line: 'b', source: 'Film' });
  assert.equal(ear.very.n, 1);
});

test('say it: right when one of the guesses has the whole answer, any case and punctuation', () => {
  assert.equal(saidRight('bitter', ['it was bitter', 'Twitter']), true);
  assert.equal(saidRight('bitter', ['Twitter', 'better']), false);
  assert.equal(saidRight('give up', ['I give up!']), true);
  assert.equal(saidRight('give up', ['up give']), false);
});

test('say it is its own mode, needs a meaning, and never comes up in mixed', () => {
  const card = { word: 'bitter', translation: 'amargo', context: 'It was bitter.' };
  assert.equal(cardKind(card, 'speak'), 'speak');
  assert.equal(cardKind({ ...card, translation: '' }, 'speak'), 'classic');
  for (const r of [0, 0.4, 0.99]) assert.notEqual(cardKind(card, 'mixed', () => r), 'speak');
});
