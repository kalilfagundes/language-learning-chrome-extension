import { test } from 'node:test';
import assert from 'node:assert/strict';
import { episodeWords } from '../src/episode-words.js';

const cues = [
  { text: 'The warden is a ruthless man.' },
  { text: 'Hope is a dangerous thing, my friend.' },
  { text: "The warden doesn't like hope." },
  { text: 'I was ruthless, and I was 100 percent sure.' },
];

test('lists the episode words worth studying, most frequent first, with an example sentence', () => {
  const words = episodeWords(cues, { lang: 'en' });
  assert.deepEqual(words.slice(0, 3), [
    { word: 'warden', count: 2, example: 'The warden is a ruthless man.' },
    { word: 'ruthless', count: 2, example: 'The warden is a ruthless man.' },
    { word: 'hope', count: 2, example: 'Hope is a dangerous thing, my friend.' },
  ]);
  const listed = words.map((w) => w.word);
  for (const common of ['the', 'is', 'a', 'my', 'i', 'was', 'and', "doesn't", '100']) {
    assert.ok(!listed.includes(common), `"${common}" is too common or not a word`);
  }
  assert.ok(listed.includes('dangerous'));
});

test('skips words already in the vocabulary book and respects the limit', () => {
  const words = episodeWords(cues, { lang: 'en', saved: new Set(['warden']), limit: 2 });
  assert.deepEqual(words.map((w) => w.word), ['ruthless', 'hope']);
});

test('leaves out character names (always capitalized, even mid-sentence)', () => {
  const list = episodeWords(
    [{ text: 'So when Andy Dufresne came to me in 1949...' }, { text: 'Andy was a banker.' }, { text: 'Hope is a dangerous thing.' }],
    { lang: 'en' },
  ).map((w) => w.word);
  assert.ok(!list.includes('andy') && !list.includes('dufresne'), list.join(','));
  assert.ok(list.includes('hope'), 'a word capitalized only at the start of a sentence is still a word');
  assert.ok(list.includes('banker'));
});

test('leaves out English contractions whose apostrophe was mangled by the subtitle encoding', () => {
  const list = episodeWords([{ text: "Thatīs very convenient. I donït know. lïm sure it's fine." }], { lang: 'en' }).map((w) => w.word);
  assert.deepEqual(list, ['convenient', 'fine']);
});
