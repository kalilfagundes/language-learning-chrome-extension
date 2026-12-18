import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, importWords, saveSentence, saveWord, toCsv, reviewWord, fillTranslations } from '../src/vocab-book.js';

test('CSV import reads the export format back, quotes and commas included', () => {
  const csv = toCsv([
    { word: 'hello', translation: 'olá', context: 'Hello, "friend".' },
    { word: 'go home', translation: 'ir para casa', context: '' },
  ]);
  assert.deepEqual(parseCsv(csv), [
    { word: 'hello', translation: 'olá', context: 'Hello, "friend".' },
    { word: 'go home', translation: 'ir para casa', context: '' },
  ]);
  // Anki / spreadsheet exports: tabs, CRLF, and a header row
  assert.deepEqual(parseCsv('Front\tBack\r\ncook\tcozinhar\r\n'), [{ word: 'cook', translation: 'cozinhar', context: '' }]);
});

test('importing merges with the book: new words are added, existing ones keep their progress', () => {
  const book = [{ word: 'cook', translation: 'cozinhar', context: '', reps: 3, interval: 15 }];
  const { words, added } = importWords(book, [
    { word: 'Cook', translation: 'cozinheiro', context: 'He is a cook.' },
    { word: 'flask', translation: 'frasco', context: '' },
  ], 1000);
  assert.equal(added, 1);
  assert.equal(words.length, 2);
  assert.equal(words[0].reps, 3, 'progress kept');
  assert.equal(words[1].word, 'flask');
});

test('saved sentences are kept once, newest first, with where they came from', () => {
  let list = [];
  list = saveSentence(list, { text: 'Get busy living, or get busy dying.', translation: 'Ocupe-se vivendo…', source: 'tt0111161', start: 5000 }, 1);
  list = saveSentence(list, { text: 'Hope is a good thing.', translation: 'A esperança é uma coisa boa.', source: 'tt0111161', start: 9000 }, 2);
  list = saveSentence(list, { text: 'Get busy living, or get busy dying.', translation: 'x', source: 'tt0111161', start: 5000 }, 3);
  assert.deepEqual(list.map((s) => s.text), ['Hope is a good thing.', 'Get busy living, or get busy dying.']);
  assert.equal(list[0].added, 2);
});

test('reviewing a word keeps the full spaced-repetition state, so the next review builds on it', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const { words } = reviewWord([{ word: 'cook', translation: 'cozinhar' }], 'cook', 4, t0);
  const [card] = words;
  // FSRS-6 (py-fsrs defaults): "good" on a new card goes to the 10-minute learning step...
  assert.equal(card.state, 'learning');
  assert.equal(card.due - t0, 10 * 60000);
  assert.ok(card.stability > 2 && card.difficulty > 1, 'FSRS stability and difficulty are stored');
  assert.equal(card.last, t0);
  // ...and "good" again graduates it to 2 days, as in py-fsrs test_review_card.
  const second = reviewWord(words, 'cook', 4, card.due).entry;
  assert.equal(second.state, 'review');
  assert.equal(second.interval, 2);
});

test('missing translations are filled in one batch, existing ones are kept', async () => {
  const calls = [];
  const translate = async (texts) => {
    calls.push(texts);
    return texts.map((t) => `pt:${t}`);
  };
  const items = [
    { word: 'gerne', translation: '' },
    { word: 'zeit', translation: 'tempo' },
    { text: 'Ich habe keine Zeit.' },
  ];
  const { items: filled, changed } = await fillTranslations(items, translate);
  assert.deepEqual(filled.map((x) => x.translation), ['pt:gerne', 'tempo', 'pt:Ich habe keine Zeit.']);
  assert.equal(changed, 2);
  assert.deepEqual(calls, [['gerne', 'Ich habe keine Zeit.']], 'one request for everything missing');
  assert.equal((await fillTranslations(filled, translate)).changed, 0, 'nothing to do the second time');
});

test('saved words and sentences keep their original-audio clip and the video they came from', () => {
  const { words, entry } = saveWord([], { word: 'Gerne', translation: 'com prazer', audioId: 'a1', videoKey: 'series/tt1:1:2' });
  assert.equal(entry.audioId, 'a1');
  assert.equal(entry.videoKey, 'series/tt1:1:2');
  assert.equal(saveWord([], { word: 'Haus', grammar: 'das Haus · pl. Häuser' }).entry.grammar, 'das Haus · pl. Häuser');
  // Saving the word again without audio keeps the clip it already has.
  assert.equal(saveWord(words, { word: 'gerne', context: 'Ich helfe gerne.' }).entry.audioId, 'a1');
  const [sentence] = saveSentence([], { text: 'Bis morgen!', translation: 'Até amanhã!', audioId: 'a2', videoKey: 'movie/tt9' });
  assert.equal(sentence.audioId, 'a2');
  assert.equal(sentence.videoKey, 'movie/tt9');
});

test('saved sentences are reviewed with FSRS too, keeping their text, translation and audio', async () => {
  const { reviewSentence } = await import('../src/vocab-book.js');
  const sentences = saveSentence([], { text: 'Bis morgen!', translation: 'Até amanhã!', audioId: 'a2' }, 0);
  const now = Date.UTC(2026, 0, 1);
  const { sentences: after, entry } = reviewSentence(sentences, 'Bis morgen!', 4, now);
  assert.equal(entry.text, 'Bis morgen!');
  assert.equal(entry.audioId, 'a2');
  assert.ok(entry.due > now, 'scheduled for later');
  assert.equal(after[0], entry);
  assert.equal(reviewSentence(sentences, 'nope', 4, now).entry, null);
});

test('saving a word again only fills what is missing: its first sentence, source and clip stay together', () => {
  const first = saveWord([], { word: 'zeit', translation: 'tempo', context: 'Keine Zeit.', source: 'Dark · S01E01', audioId: 'a1' }).words;
  const { entry } = saveWord(first, { word: 'Zeit', translation: 'hora', context: 'Zeit ist Geld.', source: 'Added manually', audioId: 'a2', grammar: 'die Zeit' });
  assert.equal(entry.translation, 'tempo');
  assert.equal(entry.context, 'Keine Zeit.');
  assert.equal(entry.source, 'Dark · S01E01');
  assert.equal(entry.audioId, 'a1');
  assert.equal(entry.grammar, 'die Zeit', 'new details are added');
  const blank = saveWord([], { word: 'haus' }).words;
  assert.equal(saveWord(blank, { word: 'haus', translation: 'casa', context: 'Ein Haus.' }).entry.translation, 'casa');
});

test('CSV export quotes a lone carriage return too, so the row survives a round trip', () => {
  const rows = parseCsv(toCsv([{ word: 'run', translation: 'correr', context: 'Run!\rNow' }]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].context, 'Run!\rNow');
});
