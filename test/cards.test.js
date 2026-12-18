import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCloze, cardKind } from '../src/cards.js';

test('blanks the saved word in its sentence, whatever its case, as a whole word', () => {
  assert.deepEqual(makeCloze('Ich habe heute keine Zeit.', 'zeit'), { before: 'Ich habe heute keine ', answer: 'Zeit', after: '.' });
  assert.deepEqual(makeCloze('Das ist ein Haus, mein Haus.', 'haus'), { before: 'Das ist ein ', answer: 'Haus', after: ', mein Haus.' });
  assert.equal(makeCloze('Ich bin hier.', 'bi'), null, 'never half a word');
  assert.equal(makeCloze('', 'zeit'), null);
  assert.deepEqual(makeCloze('Où est l’école ?', 'école'), { before: 'Où est l’', answer: 'école', after: ' ?' });
});

test('chooses the card type for the review mode', () => {
  const withAudio = { word: 'zeit', context: 'Keine Zeit.', audioId: 'a1' };
  const textOnly = { word: 'zeit', context: 'Keine Zeit.' };
  const bare = { word: 'zeit' };
  assert.equal(cardKind(withAudio, 'classic'), 'classic');
  assert.equal(cardKind(withAudio, 'listening'), 'listening');
  assert.equal(cardKind(textOnly, 'listening'), 'listening', 'falls back to the voice reading the sentence');
  assert.equal(cardKind(bare, 'listening'), 'classic', 'nothing to listen to beyond the word itself');
  assert.equal(cardKind(textOnly, 'cloze'), 'cloze');
  assert.equal(cardKind(bare, 'cloze'), 'classic');
  // Mixed: every type the card supports, picked by the random number.
  assert.equal(cardKind(withAudio, 'mixed', () => 0), 'classic');
  assert.equal(cardKind(withAudio, 'mixed', () => 0.5), 'listening');
  assert.equal(cardKind(withAudio, 'mixed', () => 0.99), 'cloze');
  assert.equal(cardKind(bare, 'mixed', () => 0.99), 'classic');
});

test('a saved sentence can be a fill-the-gap card when it contains one of your saved words', async () => {
  const { findClozeWord } = await import('../src/cards.js');
  const words = [{ word: 'zeit' }, { word: 'heute' }, { word: 'keine zeit' }];
  assert.equal(findClozeWord('Ich habe heute keine Zeit.', words), 'keine zeit', 'the longest saved word or phrase');
  assert.equal(findClozeWord('Bis morgen!', words), null);
  assert.equal(findClozeWord('Zeitung lesen', [{ word: 'zeit' }]), null, 'whole words only');
});
