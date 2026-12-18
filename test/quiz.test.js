import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuiz, blankWord, isRightAnswer, quizScore, BLANK } from '../src/quiz.js';

// Deterministic "random" for repeatable shuffles.
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const pool = [
  { word: 'river', translation: 'rio', example: 'The police dragged that river for three days.' },
  { word: 'gun', translation: 'arma', example: 'Nary a gun was found.' },
  { word: 'warden', translation: 'diretor', example: 'The warden wants to see you.' },
  { word: 'hope', translation: 'esperança', example: 'Hope is a good thing.' },
  { word: 'wall', translation: 'parede', example: 'Behind the wall.' },
  { word: 'rock', translation: 'pedra', example: 'A rock hammer.' },
];

test('blanking a word: whole words only, any case, every time', () => {
  assert.equal(blankWord('Hope is a good thing. Hope!', 'hope'), `${BLANK} is a good thing. ${BLANK}!`);
  assert.equal(blankWord('Hopeless.', 'hope'), null);
  assert.equal(blankWord('Ça va, garçon?', 'garçon'), `Ça va, ${BLANK}?`);
  assert.equal(blankWord('', 'x'), null);
});

test('questions rotate meaning, cloze and listen, each with 4 different options including the answer', () => {
  const qs = buildQuiz(pool, pool, { count: 6, random: seeded() });
  assert.equal(qs.length, 6);
  assert.deepEqual(qs.slice(0, 3).map((q) => q.kind), ['meaning', 'cloze', 'listen']);
  for (const q of qs) {
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, 4);
    assert.ok(q.options.includes(q.answer));
  }
  const meaning = qs[0];
  assert.equal(meaning.prompt, 'river');
  assert.equal(meaning.answer, 'rio');
  const cloze = qs[1];
  assert.ok(cloze.prompt.includes(BLANK));
  assert.equal(cloze.answer, 'gun');
});

test('a word without a usable translation or line gets a kind it supports; a word is asked once', () => {
  const targets = [{ word: 'Andy', translation: 'Andy', example: 'Andy, wait.' }, { word: 'river', translation: 'rio', example: '' }, { word: 'river', translation: 'rio' }];
  const qs = buildQuiz(targets, pool, { random: seeded(3) });
  assert.equal(qs.length, 2);
  assert.equal(qs[0].kind, 'cloze'); // meaning first, but "Andy" = "Andy" teaches nothing
  assert.equal(qs[1].kind, 'meaning');
});

test('too few other words for wrong options: no question', () => {
  assert.deepEqual(buildQuiz(pool.slice(0, 2), pool.slice(0, 2)), []);
});

test('score: right answers and missed words once each', () => {
  const qs = buildQuiz(pool, pool, { count: 3, random: seeded(7) });
  assert.ok(isRightAnswer(qs[0], ` ${qs[0].answer.toUpperCase()} `));
  const s = quizScore(qs, [qs[0].answer, 'nope', undefined]);
  assert.equal(s.right, 1);
  assert.equal(s.total, 3);
  assert.deepEqual(s.missed.map((m) => m.word), [qs[1].word, qs[2].word]);
});
