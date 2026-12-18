import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWiktionary, parsePhonetic } from '../src/dictionary.js';

// Shape of https://en.wiktionary.org/api/rest_v1/page/definition/<word>
const WIKTIONARY = {
  en: [
    {
      partOfSpeech: 'Adjective',
      language: 'English',
      definitions: [
        { definition: '<span class="usage-label-sense"></span> <a rel="mw:WikiLink" href="/wiki/sumptuously">Sumptuously</a> dressed.' },
        {
          definition: 'Very <a href="/wiki/beautiful">beautiful</a>.',
          parsedExamples: [{ example: 'The sunsets in Hawaii are <b>gorgeous</b>.' }],
        },
        { definition: '' },
      ],
    },
  ],
  es: [{ partOfSpeech: 'Adjective', language: 'Spanish', definitions: [{ definition: 'precioso' }] }],
};

test('turns a Wiktionary entry into plain-text senses for the learned language', () => {
  assert.deepEqual(parseWiktionary(WIKTIONARY, 'en'), [
    { partOfSpeech: 'Adjective', definition: 'Sumptuously dressed.', example: '' },
    { partOfSpeech: 'Adjective', definition: 'Very beautiful.', example: 'The sunsets in Hawaii are gorgeous.' },
  ]);
  assert.deepEqual(parseWiktionary(WIKTIONARY, 'es-ES'), [{ partOfSpeech: 'Adjective', definition: 'precioso', example: '' }]);
  assert.deepEqual(parseWiktionary(WIKTIONARY, 'fr'), []);
  assert.deepEqual(parseWiktionary(null, 'en'), []);
});

test('reads the phonetic transcription and pronunciation audio from dictionaryapi.dev', () => {
  const json = [{ phonetic: '/ˈɡɔːdʒəs/', phonetics: [{ text: '/ˈɡɔːdʒəs/', audio: '' }, { text: '/ˈɡɔɹdʒəs/', audio: 'https://x/gorgeous-us.mp3' }] }];
  assert.deepEqual(parsePhonetic(json), { phonetic: '/ˈɡɔːdʒəs/', audio: 'https://x/gorgeous-us.mp3' });
  assert.deepEqual(parsePhonetic({ title: 'No Definitions Found' }), { phonetic: '', audio: '' });
});

test('repeated senses are listed once', () => {
  const json = { es: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'to cook' }] }, { partOfSpeech: 'Verb', definitions: [{ definition: 'to cook' }] }] };
  assert.equal(parseWiktionary(json, 'es').length, 1);
});

test('CSS that Wiktionary embeds in a definition (TemplateStyles) is not shown', () => {
  const json = {
    de: [{ partOfSpeech: 'Verb', definitions: [{
      definition: 'to leave <style data-mw-deduplicate="TemplateStyles:r1">.mw-parser-output .deprecated{color:olivedrab}</style><span>[with nach]</span>',
    }] }],
  };
  assert.equal(parseWiktionary(json, 'de')[0].definition, 'to leave [with nach]');
});
