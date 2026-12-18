import test from 'node:test';
import assert from 'node:assert/strict';
import { lineNewWords, isIPlusOneLine, buildRanks, lineWords } from '../src/word-states.js';

const ranks = buildRanks(['i', 'the', 'you', 'go', 'river', 'dragged', 'police', 'gun', 'found', 'was', 'house', 'big']);
const ctx = { ranks, knownTop: 4, marks: { police: 'known', gun: 'ignored' }, vocab: new Map([['found', { interval: 3 }]]), lang: 'en' };

test('new words of a line: not known, ignored, learning or names; each once', () => {
  assert.deepEqual(lineNewWords('The police dragged the river, the river!', ctx), ['dragged', 'river']);
  assert.deepEqual(lineNewWords('I found the gun.', ctx), []); // learning + ignored + known
  assert.deepEqual(lineNewWords('Go, Andy!', ctx), []); // a name is not a new word
});

test('i+1: exactly one new word', () => {
  assert.equal(isIPlusOneLine('You dragged the police.', ctx), true);
  assert.equal(isIPlusOneLine('You dragged the river.', ctx), false);
  assert.equal(isIPlusOneLine('You go.', ctx), false);
});

test('German nouns are capitalised but still words', () => {
  const de = { ranks: buildRanks(['ich', 'das', 'sehe', 'haus']), knownTop: 3, lang: 'de' };
  assert.deepEqual(lineNewWords('Ich sehe das Haus.', de), ['haus']);
});

test('sound descriptions for the hard of hearing are not words of the dialogue', async () => {
  const { soundCueRanges, comprehension } = await import('../src/word-states.js');
  const { episodeWords } = await import('../src/episode-words.js');
  assert.deepEqual(lineNewWords('[door creaks]', ctx), []);
  assert.deepEqual(lineNewWords('(dragged) You dragged the river.', ctx), ['dragged', 'river']);
  assert.deepEqual(lineNewWords('Dragged? [music', ctx), ['dragged']); // an unclosed cue runs to the end of the line
  assert.deepEqual(soundCueRanges('Hi [laughs] there（笑）'), [[3, 11], [17, 20]]);
  assert.equal(comprehension(['[door creaks]'], ctx).total, 0);
  const words = episodeWords([{ text: '[door creaks] The river creaks.' }], { lang: 'en' }).map((w) => w.word);
  assert.ok(words.includes('creaks') && !words.includes('door'));
});

test('Japanese and Chinese lines are split into words, not counted as one long word', () => {
  const ja = lineWords('私は学生です', 'ja').map((w) => w.word);
  assert.ok(ja.length >= 3, ja.join('|'));
  const zh = lineWords('我喜欢看电影', 'zh').map((w) => w.word);
  assert.ok(zh.length >= 3, zh.join('|'));
});

test('a dialogue dash opens a sentence, so the word after it counts as a sentence start', () => {
  const words = lineWords('-Maybe. -Sure thing.', 'en');
  assert.deepEqual(words.filter((w) => w.sentenceStart).map((w) => w.word), ['maybe', 'sure']);
});

test('English OCR: a lower-case l standing for I is put back, real words are left alone', async () => {
  const { fixEnglishOcr } = await import('../src/word-states.js');
  assert.equal(fixEnglishOcr('l was sobering up.'), 'I was sobering up.');
  assert.equal(fixEnglishOcr("lf they say so. lt's fine, l'm here, l'll go. lsn't it?"), "If they say so. It's fine, I'm here, I'll go. Isn't it?");
  assert.equal(fixEnglishOcr('-l know.'), '-I know.');
  assert.equal(fixEnglishOcr('little lamb, all well, lot, list, line, LT'), 'little lamb, all well, lot, list, line, LT');
});
