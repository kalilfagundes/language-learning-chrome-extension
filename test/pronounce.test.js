import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOpenPronounce, mapPronunciation, pronunciationLang } from '../src/pronounce.js';

// Trimmed POST /pronunciation response, in the shape built by openpronounce/speech.py + phones.py.
const RESPONSE = {
  score: 62.4,
  scores: { total: 62.4, accuracy: 58.1, fluency: 71.0, prosodic: 64.3 },
  transcribe: 'hope is a gud thing',
  reliable: false,
  reasons: ['recording noisy'],
  audio_quality: { duration: 2.1, level_db: -24, clipping_ratio: 0, snr_db: 8, issues: ['noisy'] },
  differences: {
    words: [
      { position: 0, word: 'Hope', expected: ['h', 'oʊ', 'p'], actual: ['h', 'oʊ', 'p'], start: 0.1, end: 0.4, confidence: 0.08, mispronounced: false,
        phones: [{ expected: 'h', heard: 'h', confidence: 0.02, start: 0.1, end: 0.15 }] },
      { position: 1, word: 'is', expected: ['ɪ', 'z'], actual: [], start: 0.4, end: 0.5, confidence: 0.91, mispronounced: true, missing: true, phones: [] },
      { position: 2, word: 'good', expected: ['ɡ', 'ʊ', 'd'], actual: ['ɡ', 'ʌ', 'd'], start: 0.6, end: 0.9, confidence: 0.74, mispronounced: true,
        phones: [
          { expected: 'ɡ', heard: 'ɡ', confidence: 0.05, start: 0.6, end: 0.65 },
          { expected: 'ʊ', heard: 'ʌ', confidence: 0.88, start: 0.65, end: 0.8 },
          { expected: 'd', heard: 'd', confidence: 0.1, start: 0.8, end: 0.9 },
        ] },
      { position: 3, word: 'Shawshank', expected: [], actual: [], start: 1, end: 1.5, confidence: 0, mispronounced: false, guessed: true, phones: [] },
    ],
    extra: [{ after: 2, before: 3, start: 0.9, end: 1.0, heard: ['ə', 'm'] }],
  },
};

test('turns an OpenPronounce analysis into scores and per-word results for the learner', () => {
  const r = mapPronunciation(RESPONSE);
  assert.deepEqual(
    { score: r.score, accuracy: r.accuracy, fluency: r.fluency, prosody: r.prosody, reliable: r.reliable, reasons: r.reasons, heard: r.heard },
    { score: 62, accuracy: 58, fluency: 71, prosody: 64, reliable: false, reasons: ['recording noisy'], heard: 'hope is a gud thing' },
  );
  assert.deepEqual(r.words.map((w) => [w.word, w.status, w.score]), [
    ['Hope', 'good', 92],
    ['is', 'missing', 0],
    ['good', 'wrong', 26],
    ['Shawshank', 'unknown', null],
  ]);
  assert.deepEqual(r.words[2].sounds, { expected: 'ɡʊd', heard: 'ɡʌd' });
  assert.deepEqual(r.words[2].wrongPhones, [{ expected: 'ʊ', heard: 'ʌ' }]);
  assert.deepEqual(r.extra, [{ after: 'good', heard: 'əm' }]);
});

test('falls back to the formula score when the language has no trained scorer', () => {
  const r = mapPronunciation({ score: 47.26, scores: null, differences: { words: [] }, reliable: true, reasons: [] });
  assert.equal(r.score, 47);
  assert.equal(r.accuracy, null);
});

test('only the languages OpenPronounce supports are sent to it', () => {
  assert.deepEqual(['en', 'fr', 'es', 'de', 'it', 'pt', 'nl'].map(pronunciationLang), ['en', 'fr', 'es', 'de', 'it', 'pt', 'nl']);
  assert.equal(pronunciationLang('ja'), null);
  assert.equal(pronunciationLang('zh-CN'), null);
});

test('posts the recording and the expected sentence to the local server', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return url.endsWith('/health') ? Response.json({ status: 'ok' }) : Response.json(RESPONSE);
  };
  const op = createOpenPronounce({ baseUrl: 'http://localhost:8000/', fetchImpl });
  assert.equal(await op.health(), true);
  const audio = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });
  const r = await op.assess(audio, 'Hope is a good thing.', 'en');
  assert.equal(r.score, 62);
  const post = calls.find((c) => c.url === 'http://localhost:8000/pronunciation');
  assert.equal(post.init.method, 'POST');
  const form = post.init.body;
  assert.equal(form.get('expected_text'), 'Hope is a good thing.');
  assert.equal(form.get('lang'), 'en');
  assert.equal(form.get('file').name, 'speech.webm');
});

test('a server error explains itself', async () => {
  const op = createOpenPronounce({ baseUrl: 'http://localhost:8000', fetchImpl: async () => new Response('', { status: 500 }) });
  await assert.rejects(op.assess(new Blob([]), 'Hi.', 'en'), /OpenPronounce server error 500/);
  const down = createOpenPronounce({ baseUrl: 'http://localhost:8000', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(await down.health(), false);
});
