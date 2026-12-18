import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleTranslator } from '../src/translators/google.js';

// Fake Google endpoint: one translation per `q`, like translate_a/t.
function fakeGoogle({ failFirst = 0 } = {}) {
  const calls = [];
  let failures = failFirst;
  const fetchImpl = async (url, init) => {
    const qs = new URLSearchParams(init.body);
    const lines = qs.getAll('q');
    calls.push(lines.length);
    if (failures > 0) {
      failures--;
      return new Response('Too Many Requests', { status: 429 });
    }
    return Response.json(lines.map((l) => `pt(${l})`));
  };
  return { fetchImpl, calls };
}

test('translates a whole film in a handful of requests, one translation per subtitle line', async () => {
  const google = fakeGoogle();
  const translate = createGoogleTranslator({ fetchImpl: google.fetchImpl, sleep: async () => {} });
  const lines = Array.from({ length: 1670 }, (_, i) => `Line ${i}, with a comma. And a second sentence!`);
  const out = await translate(lines, 'en', 'pt');
  assert.equal(out.length, 1670);
  assert.equal(out[0], 'pt(Line 0, with a comma. And a second sentence!)');
  assert.equal(out[1669], 'pt(Line 1669, with a comma. And a second sentence!)');
  assert.ok(google.calls.length <= 15, `expected ≤ 15 requests, got ${google.calls.length}`);
  assert.ok(google.calls.every((n) => n > 1), 'never one request per line');
});

test('waits and retries when Google answers 429 Too Many Requests', async () => {
  const google = fakeGoogle({ failFirst: 2 });
  const waits = [];
  const translate = createGoogleTranslator({ fetchImpl: google.fetchImpl, sleep: async (ms) => waits.push(ms) });
  const out = await translate(['Hello.', 'Bye.'], 'en', 'pt');
  assert.deepEqual(out, ['pt(Hello.)', 'pt(Bye.)']);
  assert.equal(waits.length, 2);
  assert.ok(waits[1] > waits[0], 'backs off progressively');
});
