import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, mergeBackup, BACKUP_FORMAT } from '../src/backup.js';

const settings = { learn: 'ger', native: 'pob', theme: 'dark', anthropicKey: 'sk-secret', deeplKey: 'dl-secret' };

test('a backup holds words, sentences, watch-later, settings and the audio clips, but never API keys', () => {
  const backup = buildBackup({
    vocab: [{ word: 'zeit', audioId: 'a1' }],
    sentences: [{ text: 'Bis morgen!', audioId: 's1' }],
    watchLater: [{ key: 'movie/tt1', at: 60 }],
    settings,
    audio: { a1: 'AAA', s1: 'BBB', orphan: 'CCC' },
    now: 1700000000000,
  });
  assert.equal(backup.format, BACKUP_FORMAT);
  assert.equal(backup.exportedAt, 1700000000000);
  assert.deepEqual(backup.audio, { a1: 'AAA', s1: 'BBB' }, 'only clips still in use');
  assert.equal(backup.settings.anthropicKey, undefined);
  assert.equal(backup.settings.deeplKey, undefined);
  assert.equal(backup.settings.theme, 'dark');
});

test('restoring merges with what is already here instead of wiping it', () => {
  const current = {
    vocab: [
      { word: 'zeit', translation: 'tempo', due: 100, last: 50, reps: 3 },
      { word: 'haus', translation: '' },
    ],
    sentences: [{ text: 'Hallo!', translation: 'Olá!', last: 10, reps: 1 }],
    watchLater: [{ key: 'movie/tt1', at: 10, added: 5 }],
    settings: { ...settings, accent: 'amber' },
  };
  const backup = buildBackup({
    vocab: [
      { word: 'zeit', translation: 'tempo', due: 900, last: 800, reps: 7, audioId: 'a1' }, // reviewed more recently elsewhere
      { word: 'haus', translation: 'casa', grammar: 'das Haus' },
      { word: 'neu', translation: 'novo' },
    ],
    sentences: [{ text: 'Hallo!', translation: 'Olá!', last: 900, reps: 5 }, { text: 'Bis morgen!', translation: 'Até amanhã!' }],
    watchLater: [{ key: 'movie/tt1', at: 99, added: 9 }],
    settings: { ...settings, theme: 'light', accent: 'pink' },
    audio: { a1: 'AAA', unused: 'ZZZ' },
  });
  backup.audio.unused = 'ZZZ'; // a clip no item refers to
  const defaults = { theme: 'system', accent: 'amber' };
  const { vocab, sentences, watchLater, settings: merged, audio, added } = mergeBackup(current, backup, defaults);
  const byWord = Object.fromEntries(vocab.map((w) => [w.word, w]));
  assert.equal(byWord.zeit.reps, 7, 'the most recently reviewed copy wins');
  assert.equal(byWord.zeit.audioId, 'a1');
  assert.equal(byWord.haus.translation, 'casa', 'gaps are filled');
  assert.equal(byWord.haus.grammar, 'das Haus');
  assert.ok(byWord.neu);
  assert.equal(sentences.length, 2);
  assert.equal(sentences.find((x) => x.text === 'Hallo!').reps, 5, 'sentences too: the copy reviewed last wins');
  assert.equal(watchLater[0].at, 99, 'newer watch-later entry');
  assert.equal(merged.theme, 'dark', 'a setting changed on this computer stays');
  assert.equal(merged.accent, 'pink', 'a setting still at its default takes the backup value');
  assert.equal(merged.anthropicKey, 'sk-secret', 'keys on this computer stay');
  assert.deepEqual(audio, { a1: 'AAA' }, 'only clips some item uses');
  assert.deepEqual(added, { words: 1, sentences: 1 });
});

test('rejects files that are not a backup of this extension', () => {
  assert.throws(() => mergeBackup({ vocab: [], sentences: [], watchLater: [], settings: {} }, { hello: 1 }), /not a backup/i);
});

test('the by-ear list travels in the backup and merges, this computer winning', () => {
  const backup = buildBackup({ earGaps: { bitter: { n: 2 }, river: { n: 1 } } });
  assert.deepEqual(backup.earGaps, { bitter: { n: 2 }, river: { n: 1 } });
  const merged = mergeBackup({ vocab: [], sentences: [], watchLater: [], settings: {}, earGaps: { bitter: { n: 5 } } }, backup);
  assert.deepEqual(merged.earGaps, { bitter: { n: 5 }, river: { n: 1 } });
});
