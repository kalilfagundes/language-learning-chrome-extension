import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLearningSubtitle } from '../src/pipeline.js';

// Fake translator: a deterministic dictionary, so expected output is a known literal.
const DICT = {
  'Hello there.': 'Olá.',
  'How are you?': 'Como vai?',
  'I think that we should': 'Eu acho que devemos',
  'go home now.': 'ir para casa agora.',
  'I think that we should go home now.': 'Acho que devemos ir para casa agora.',
  'Wait!': 'Espere!',
};
const fakeTranslate = async (texts) => texts.map((t) => DICT[t] ?? `[${t}]`);

const SRT = `1
00:00:01,000 --> 00:00:02,500
Hello there.

2
00:00:03,000 --> 00:00:04,000
How are you?
`;

test('dual mode puts the original line above its translation', async () => {
  const out = await buildLearningSubtitle(SRT, { mode: 'dual', translate: fakeTranslate });
  assert.equal(
    out,
    `1
00:00:01,000 --> 00:00:02,500
Hello there.
<i>Olá.</i>

2
00:00:03,000 --> 00:00:04,000
How are you?
<i>Como vai?</i>
`,
  );
});

const FRAGMENTED = `1
00:00:10,000 --> 00:00:11,000
I think that we should

2
00:00:11,200 --> 00:00:12,500
go home now.

3
00:00:20,000 --> 00:00:20,800
Wait!
`;

test('sentences mode merges fragmented cues into one sentence and translates it whole', async () => {
  const out = await buildLearningSubtitle(FRAGMENTED, { mode: 'sentences', translate: fakeTranslate });
  assert.equal(
    out,
    `1
00:00:10,000 --> 00:00:12,500
I think that we should go home now.
<i>Acho que devemos ir para casa agora.</i>

2
00:00:20,000 --> 00:00:20,800
Wait!
<i>Espere!</i>
`,
  );
});

test('sentences mode does not merge across a long pause even without punctuation', async () => {
  const srt = `1
00:00:01,000 --> 00:00:02,000
Hello there

2
00:00:09,000 --> 00:00:10,000
How are you?
`;
  const out = await buildLearningSubtitle(srt, { mode: 'sentences', translate: async (t) => t.map(() => 'x') });
  assert.equal((out.match(/-->/g) || []).length, 2);
});

test('annotated mode highlights saved words with their gloss and omits the full translation', async () => {
  const srt = `1
00:00:01,000 --> 00:00:03,000
The Weather is gorgeous, isn't it?
`;
  const vocabulary = [
    { word: 'gorgeous', translation: 'lindo' },
    { word: 'weather', translation: 'tempo' },
  ];
  const out = await buildLearningSubtitle(srt, {
    mode: 'annotated',
    translate: async () => assert.fail('annotated mode must not translate whole lines'),
    vocabulary,
  });
  assert.equal(
    out,
    `1
00:00:01,000 --> 00:00:03,000
The <font color="#ffd54f">Weather</font> <i>(tempo)</i> is <font color="#ffd54f">gorgeous</font> <i>(lindo)</i>, isn't it?
`,
  );
});

test('translation-first option puts the translation on top', async () => {
  const out = await buildLearningSubtitle(SRT, { mode: 'dual', translate: fakeTranslate, translationFirst: true });
  assert.match(out, /<i>Olá\.<\/i>\nHello there\./);
});

test('dual mode also highlights saved words in the original line', async () => {
  const out = await buildLearningSubtitle(SRT, {
    mode: 'dual',
    translate: fakeTranslate,
    vocabulary: [{ word: 'there', translation: 'lá' }],
  });
  assert.match(out, /Hello <font color="#ffd54f">there<\/font>\.\n<i>Olá\.<\/i>/);
});

test('sentences mode joins a line ending in "..." with a continuation starting with "..."', async () => {
  const srt = `1
00:01:51,822 --> 00:01:53,790
Mr. Dufresne, describe...

2
00:01:53,991 --> 00:01:58,325
...the confrontation you had.
`;
  const out = await buildLearningSubtitle(srt, { mode: 'sentences', translate: async (t) => t.map(() => 'x') });
  assert.match(out, /00:01:51,822 --> 00:01:58,325\nMr\. Dufresne, describe the confrontation you had\.\n/);
});
