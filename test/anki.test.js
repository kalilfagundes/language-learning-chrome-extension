import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAnkiNotes, createAnkiConnect, ANKI_MODEL } from '../src/anki.js';

const words = [
  { word: 'gerne', translation: 'com prazer', context: 'Ich helfe dir gerne.', source: 'Dark · S01E01', audioId: 'a1' },
  { word: 'zeit', translation: 'tempo', context: '', source: '' },
];
const sentences = [{ text: 'Bis morgen!', translation: 'Até amanhã!', source: 'Dark · S01E02', audioId: 's1' }];

test('builds one note per saved word and sentence, with the original audio attached', async () => {
  const audio = { a1: 'UklGRg==', s1: 'UklGRh==' };
  const notes = await buildAnkiNotes({ words, sentences, deck: 'German::Stremio', audioFor: async (id) => audio[id] ?? null });
  assert.equal(notes.length, 3);
  const [gerne, zeit, line] = notes;
  assert.equal(gerne.deckName, 'German::Stremio');
  assert.equal(gerne.modelName, ANKI_MODEL.name);
  assert.equal(gerne.fields.Front, 'gerne');
  assert.equal(gerne.fields.Back, 'com prazer');
  assert.equal(gerne.fields.Context, 'Ich helfe dir <b>gerne</b>.');
  assert.equal(gerne.fields.Source, 'Dark · S01E01');
  assert.deepEqual(gerne.audio, [{ data: 'UklGRg==', filename: 'sll-a1.wav', fields: ['Audio'] }]);
  assert.equal(zeit.audio, undefined, 'no clip, no attachment');
  assert.equal(line.fields.Front, 'Bis morgen!');
  assert.equal(line.fields.Back, 'Até amanhã!');
  assert.ok(line.tags.includes('sentence'));
  assert.ok(gerne.tags.includes('word'));
  assert.equal(gerne.options.allowDuplicate, false);
});

test('escapes HTML so a saved line never breaks the Anki card', async () => {
  const [note] = await buildAnkiNotes({ words: [{ word: 'a<b', translation: 'x & y', context: '' }], sentences: [], deck: 'D' });
  assert.equal(note.fields.Front, 'a&lt;b');
  assert.equal(note.fields.Back, 'x &amp; y');
  const [haus] = await buildAnkiNotes({ words: [{ word: 'haus', translation: 'casa', grammar: 'das Haus · pl. Häuser' }], deck: 'D' });
  assert.equal(haus.fields.Back, 'casa<div class="gram">das Haus · pl. Häuser</div>');
});

/** A fake AnkiConnect: records the actions it receives. */
function fakeAnki({ models = ['Basic'], addable = null, permission = 'granted', fields = ANKI_MODEL.fields, templates = ANKI_MODEL.templates.map((t) => t.Name) } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const { action, params, version } = JSON.parse(init.body);
    calls.push({ action, params, version, url });
    const result = {
      requestPermission: { permission },
      modelNames: models,
      createModel: {},
      modelFieldNames: fields,
      modelTemplateNames: templates,
      modelFieldAdd: null,
      modelTemplateAdd: null,
      createDeck: 1,
      canAddNotes: (params?.notes || []).map((_, i) => (addable ? addable[i] : true)),
      addNotes: (params?.notes || []).map((_, i) => 1000 + i),
    }[action];
    return { ok: true, json: async () => ({ result, error: null }) };
  };
  return { fetch, calls };
}

test('exports: asks permission, creates the note type and deck once, adds only notes not already in Anki', async () => {
  const anki = fakeAnki({ addable: [true, false, true] });
  const client = createAnkiConnect({ url: 'http://127.0.0.1:8765', fetch: anki.fetch });
  const notes = await buildAnkiNotes({ words, sentences, deck: 'Stremio' });
  const { added, skipped } = await client.exportNotes(notes, 'Stremio');
  assert.equal(added, 2);
  assert.equal(skipped, 1);
  const actions = anki.calls.map((c) => c.action);
  assert.deepEqual(actions, ['requestPermission', 'modelNames', 'createModel', 'createDeck', 'canAddNotes', 'addNotes']);
  assert.ok(anki.calls.every((c) => c.version === 6));
  assert.equal(anki.calls.find((c) => c.action === 'addNotes').params.notes.length, 2);
  assert.deepEqual(anki.calls.find((c) => c.action === 'createModel').params.inOrderFields, ANKI_MODEL.fields);
});

test('listening and fill-the-gap cards: the gap is filled in, and cards without audio get no listening card', async () => {
  const [gerne, zeit] = await buildAnkiNotes({ words, sentences: [], deck: 'D', audioFor: async (id) => (id === 'a1' ? 'UklGRg==' : null) });
  assert.equal(gerne.fields.Cloze, 'Ich helfe dir <span class="gap">_____</span>.');
  assert.equal(zeit.fields.Cloze, '', 'no sentence, no gap card');
  const names = ANKI_MODEL.templates.map((t) => t.Name);
  assert.deepEqual(names, ['Recognition', 'Listening', 'Fill the gap']);
  const listening = ANKI_MODEL.templates.find((t) => t.Name === 'Listening');
  assert.match(listening.Front, /^\{\{#Audio\}\}[\s\S]*\{\{\/Audio\}\}$/, 'Anki skips the card when there is no audio');
});

test('upgrades a note type created by an older version (adds the new field and card types)', async () => {
  const anki = fakeAnki({ models: [ANKI_MODEL.name], fields: ['Front', 'Back', 'Context', 'Source', 'Audio'], templates: ['Recognition'] });
  await createAnkiConnect({ fetch: anki.fetch }).exportNotes([], 'D');
  assert.deepEqual(anki.calls.filter((c) => c.action === 'modelFieldAdd').map((c) => c.params.fieldName), ['Cloze']);
  assert.deepEqual(anki.calls.filter((c) => c.action === 'modelTemplateAdd').map((c) => c.params.template.Name), ['Listening', 'Fill the gap']);
});

test('does not recreate the note type when Anki already has it', async () => {
  const anki = fakeAnki({ models: ['Basic', ANKI_MODEL.name] });
  await createAnkiConnect({ fetch: anki.fetch }).exportNotes(await buildAnkiNotes({ words, sentences: [], deck: 'D' }), 'D');
  assert.ok(!anki.calls.some((c) => c.action === 'createModel'));
});

test('explains what to do when Anki refuses or is not running', async () => {
  const denied = createAnkiConnect({ fetch: fakeAnki({ permission: 'denied' }).fetch });
  await assert.rejects(denied.exportNotes([], 'D'), /allow/i);
  const offline = createAnkiConnect({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(offline.exportNotes([], 'D'), /AnkiConnect/);
});
