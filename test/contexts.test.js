import test from 'node:test';
import assert from 'node:assert/strict';
import { addContexts, MAX_CONTEXTS } from '../src/vocab-book.js';
import { rotateContext } from '../src/cards.js';

const book = [{ word: 'bitter', translation: 'amargo', context: 'It was very bitter.', source: 'Film A', audioId: 'a1' }];

test('a new line is kept as another context; the saved line and repeats are not added twice', () => {
  const items = [
    { word: 'Bitter', context: 'Bitter coffee again.', source: 'Film B' },
    { word: 'bitter', context: 'It was very bitter.', source: 'Film B' },
    { word: 'bitter', context: 'Bitter coffee again.', source: 'Film C' },
    { word: 'sweet', context: 'So sweet.', source: 'Film B' },
  ];
  const { words, added } = addContexts(book, items);
  assert.equal(added, 1);
  assert.deepEqual(words[0].contexts, [{ text: 'Bitter coffee again.', source: 'Film B' }]);
  assert.equal(words.length, 1); // unsaved words are not added
  assert.equal(addContexts(words, items).added, 0);
});

test('at most MAX_CONTEXTS extra lines, newest kept', () => {
  const items = Array.from({ length: MAX_CONTEXTS + 2 }, (_, i) => ({ word: 'bitter', context: `bitter ${i}`, source: '' }));
  const { words } = addContexts(book, items);
  assert.equal(words[0].contexts.length, MAX_CONTEXTS);
  assert.equal(words[0].contexts.at(-1).text, `bitter ${MAX_CONTEXTS + 1}`);
});

test('reviews take turns between the saved line and the other lines', () => {
  const card = { ...book[0], contexts: [{ text: 'Bitter coffee again.', source: 'Film B' }, { text: 'no match here', source: 'Film C' }] };
  assert.equal(rotateContext({ ...card, reps: 0 }).context, 'It was very bitter.');
  assert.equal(rotateContext({ ...card, reps: 0 }).audioId, 'a1');
  const other = rotateContext({ ...card, reps: 1 });
  assert.equal(other.context, 'Bitter coffee again.');
  assert.equal(other.source, 'Film B');
  assert.equal(other.audioId, undefined); // the clip belongs to the saved line
  assert.equal(other.otherScene, true);
  assert.equal(rotateContext({ ...card, reps: 2 }).context, 'It was very bitter.'); // "no match here" is skipped
  assert.equal(rotateContext(book[0]), book[0]);
});
