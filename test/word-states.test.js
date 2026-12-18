import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  frequencyCode, frequencyUrl, parseFrequency, buildRanks, wordStatus, looksLikeName, isRecommended, lineWords, comprehension, KNOWN_DAYS,
} from '../src/word-states.js';

const ranks = buildRanks(parseFrequency('ich 5890279\nsie 3806767\ndas 3122198\nist 3025610\nhaus 900\nbeeilen 500\nweichen 90\n'));

test('frequency list: FrequencyWords codes and "word count" lines', () => {
  assert.equal(frequencyCode('de'), 'de');
  assert.equal(frequencyCode('pt-BR'), 'pt_br');
  assert.equal(frequencyCode('zh-CN'), 'zh_cn');
  assert.equal(frequencyCode('iw'), 'he');
  assert.equal(frequencyCode('ja'), '');
  assert.equal(frequencyUrl('ja'), '');
  assert.match(frequencyUrl('de'), /FrequencyWords\/master\/content\/2018\/de\/de_50k\.txt$/);
  assert.deepEqual(parseFrequency('Ich 10\nich 9\n123 8\ndas 7\n', 10), ['ich', 'das']);
  assert.equal(ranks.get('ich'), 1);
  assert.equal(ranks.get('weichen'), 7);
});

test('status: marks win, then the flashcard (21 days = known), then "the N most common", else new', () => {
  const vocab = new Map([['beeilen', { interval: 3 }], ['haus', { interval: KNOWN_DAYS }]]);
  const ctx = { marks: { weichen: 'ignored', ist: 'known' }, vocab, ranks, knownTop: 3 };
  assert.equal(wordStatus('weichen', ctx), 'ignored');
  assert.equal(wordStatus('ist', ctx), 'known');
  assert.equal(wordStatus('beeilen', ctx), 'learning');
  assert.equal(wordStatus('haus', ctx), 'known');
  assert.equal(wordStatus('das', ctx), 'known'); // rank 3 ≤ knownTop
  assert.equal(wordStatus('schwachkopf', ctx), 'new');
  // a saved word never reviewed is being learned; marking it known overrides the card
  assert.equal(wordStatus('neu', { vocab: new Map([['neu', {}]]) }), 'learning');
  assert.equal(wordStatus('beeilen', { ...ctx, marks: { beeilen: 'known' } }), 'known');
});

test('names: capitalised and unknown to the list; mid-sentence capitals only where nouns are not capitalised', () => {
  assert.equal(looksLikeName('Homelander', { ranks, lang: 'de' }), true);
  assert.equal(looksLikeName('Haus', { ranks, lang: 'de' }), false); // a German noun
  assert.equal(looksLikeName('haus', { ranks, lang: 'de' }), false);
  const en = buildRanks(['the', 'paris', 'house']);
  assert.equal(looksLikeName('Paris', { ranks: en, lang: 'en', sentenceStart: false }), true);
  assert.equal(looksLikeName('House', { ranks: en, lang: 'en', sentenceStart: true }), false);
});

test('i+1: only new, common enough and not a name', () => {
  assert.equal(isRecommended('Haus', 'new', { ranks, recommendTop: 6, lang: 'de' }), true);
  assert.equal(isRecommended('weichen', 'new', { ranks, recommendTop: 6, lang: 'de' }), false); // rank 7: too rare
  assert.equal(isRecommended('Haus', 'learning', { ranks, recommendTop: 6, lang: 'de' }), false);
  assert.equal(isRecommended('Homelander', 'new', { ranks, recommendTop: 6, lang: 'de' }), false);
  assert.equal(isRecommended('Haus', 'new', { ranks: new Map(), lang: 'de' }), false); // no list: nothing to recommend
});

test('line words: no numbers, sentence starts after . ! ? and dashes', () => {
  assert.deepEqual(
    lineWords('-Du redest Müll. -Es geht 2 Mal!').map((w) => [w.token, w.sentenceStart]),
    [['Du', true], ['redest', false], ['Müll', false], ['Es', true], ['geht', false], ['Mal', false]],
  );
});

test('comprehension: known over words that are not ignored or names, and distinct words to learn', () => {
  const ctx = { marks: { ich: 'known', sie: 'known' }, ranks, knownTop: 0, recommendTop: 6, lang: 'de' };
  const r = comprehension(['Ich sehe das Haus.', 'Homelander! Sie sieht das Haus.'], ctx);
  // words counted: ich sehe das haus sie sieht das haus (Homelander is a name) = 8, known: ich, sie = 2
  assert.equal(r.total, 8);
  assert.equal(r.pct, 25);
  assert.equal(r.toLearn, 2); // das, haus (sehe/sieht are not in the list)
  assert.equal(comprehension([], ctx).pct, null);
});
