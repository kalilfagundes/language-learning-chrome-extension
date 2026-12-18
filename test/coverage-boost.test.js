import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageBoost, buildRanks } from '../src/word-states.js';

const ranks = buildRanks(['i', 'the', 'you', 'a', 'is', 'river', 'boat', 'cold', 'water', 'bridge', 'stone']);
const ctx = { ranks, knownTop: 5, marks: { stone: 'ignored' }, vocab: new Map([['cold', { interval: 2 }]]), lang: 'en' };
const lines = ['The river is cold.', 'You see the river?', 'I see a boat on the river.', 'The boat is cold.', 'Water, stone, bridge.', 'More water!'];

test('picks the words said most often, and says how much the episode would be understood after them', () => {
  const r = coverageBoost(lines, ctx);
  assert.deepEqual(r.words.map((w) => w.word), ['river', 'boat', 'cold', 'water']);
  assert.equal(r.words[0].count, 3);
  assert.equal(r.said, 9);
  assert.equal(r.words[0].example, 'The river is cold.');
  assert.ok(r.after > r.pct);
  assert.equal(r.after, 82); // 22 words ("More" is not in the list: a name): 9 known + 9 from the list
});

test('words said once are left out, ignored words never count, and max caps the list', () => {
  const r = coverageBoost(lines, ctx, { max: 2 });
  assert.equal(r.words.length, 2);
  assert.ok(!coverageBoost(lines, ctx).words.some((w) => w.word === 'bridge' || w.word === 'stone'));
});

test('a word never written in lower case in the episode is a name, even if the frequency list has it', () => {
  const named = buildRanks(['i', 'the', 'is', 'andy', 'river']);
  const r = coverageBoost(['Andy is here.', 'The river, Andy!', 'I like Andy.', 'The river.'], { ranks: named, knownTop: 3, lang: 'en' });
  assert.deepEqual(r.words.map((w) => w.word), ['river']);
  assert.equal(r.words[0].token, 'river'); // shown as it is written mid-sentence
});

test('no words: nothing to prepare', () => {
  assert.deepEqual(coverageBoost([], ctx), { pct: null, after: null, said: 0, words: [] });
});
