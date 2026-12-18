import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPhrases } from '../src/phrases.js';

const found = (text) => findPhrases(text, 'en').map((p) => text.slice(p.start, p.end));

test('finds phrasal verbs in any tense, as written in the line', () => {
  assert.deepEqual(found('I gave up smoking.'), ['gave up']);
  assert.deepEqual(found("We're running out of time!"), ['running out of']);
  assert.deepEqual(found('She looks forward to it.'), ['looks forward to']);
  assert.deepEqual(found('Got it, I will figure it out.'), ['figure it out']);
});

test('finds common idioms and does not match inside other words', () => {
  assert.deepEqual(found('By the way, it was a piece of cake.'), ['By the way', 'piece of cake']);
  assert.deepEqual(found('The upset dog gives a look.'), []);
});

test('reports the dictionary form so the learner can save it', () => {
  assert.equal(findPhrases('He took off his hat.', 'en')[0].phrase, 'take off');
  assert.deepEqual(findPhrases('Ele desistiu.', 'pt'), [], 'only English for now');
});
