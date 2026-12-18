import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswer } from '../src/answer-check.js';

test('scores what the learner typed or said against the subtitle line, word by word', () => {
  const r = checkAnswer('I think that we should go home now.', 'i think we should go home');
  assert.equal(r.score, 75); // 6 of 8 words
  assert.deepEqual(r.words, [
    { word: 'I', ok: true },
    { word: 'think', ok: true },
    { word: 'that', ok: false },
    { word: 'we', ok: true },
    { word: 'should', ok: true },
    { word: 'go', ok: true },
    { word: 'home', ok: true },
    { word: 'now', ok: false },
  ]);
});

test('ignores case, punctuation and apostrophe style; order matters', () => {
  assert.equal(checkAnswer("Don't move!", 'dont move').score, 100);
  assert.equal(checkAnswer('Don’t move!', "don't move").score, 100);
  assert.equal(checkAnswer('go home', 'home go').score, 50, 'words must come in order');
  assert.equal(checkAnswer('', 'anything').score, 0);
});
