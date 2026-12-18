// Regression tests for the bugs found in the full code review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lookUp } from '../src/dictionary.js';
import { episodeWords } from '../src/episode-words.js';
import { parseSubtitles, serializeSrt } from '../src/srt.js';
import { parseTtml } from '../src/ttml.js';
import { sniffFormat, captionCues } from '../src/captions.js';
import { mergeBackup, BACKUP_FORMAT } from '../src/backup.js';
import { createVocabStore } from '../src/vocab-store.js';
import { createApp } from '../src/app.js';
import { encodeConfig } from '../src/config.js';

test('dictionary: a German noun is looked up with its capital (Wiktionary titles are case-sensitive)', async () => {
  const pages = {
    Haus: { de: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'house; building' }] }] },
    haus: { de: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'singular imperative of hausen' }] }] },
  };
  const asked = [];
  const fetchImpl = async (url) => {
    const title = decodeURIComponent(url.split('/').pop());
    asked.push(title);
    return pages[title] ? { ok: true, json: async () => pages[title] } : { ok: false };
  };
  const { senses } = await lookUp('Haus', 'de', fetchImpl);
  assert.equal(senses[0].definition, 'house; building');
  const lower = await lookUp('haus', 'de', fetchImpl);
  assert.ok(lower.senses.some((s) => s.definition === 'house; building'), 'the noun is found from a lower-cased word too');
  const none = await lookUp('Mädchen', 'de', async (url) =>
    decodeURIComponent(url.split('/').pop()) === 'Mädchen' ? { ok: true, json: async () => ({ de: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'girl' }] }] }) } : { ok: false },
  );
  assert.equal(none.senses[0].definition, 'girl');
});

test('episode words: German nouns are not taken for names', () => {
  const cues = ['Ich habe heute keine Zeit.', 'Das Haus ist leer.', 'Mein Bruder kommt.'].map((text) => ({ text }));
  const words = episodeWords(cues, { lang: 'de' }).map((w) => w.word);
  for (const noun of ['zeit', 'haus', 'bruder']) assert.ok(words.includes(noun), noun);
  // English keeps the name heuristic.
  const en = episodeWords([{ text: 'I saw Jonathan yesterday.' }], { lang: 'en' }).map((w) => w.word);
  assert.ok(!en.includes('jonathan'));
});

test('SRT: separator lines holding spaces or a no-break space still split cues', () => {
  for (const sep of [' ', ' ', '\t ']) {
    const cues = parseSubtitles(`1\n00:00:01,000 --> 00:00:02,000\nHallo\n${sep}\n2\n00:00:03,000 --> 00:00:04,000\nTschüss\n`);
    assert.deepEqual(cues.map((c) => c.text), ['Hallo', 'Tschüss']);
  }
});

test('TTML: an indented <br/> keeps both lines, also through the SRT round trip', () => {
  const doc = `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>
    <p begin="00:00:01.000" end="00:00:03.000">
      Erste Zeile
      <br/>
      Zweite Zeile
    </p>
  </div></body></tt>`;
  const [cue] = parseTtml(doc);
  assert.equal(cue.text, 'Erste Zeile\nZweite Zeile');
  assert.equal(parseSubtitles(serializeSrt([cue]))[0].text, 'Erste Zeile\nZweite Zeile');
  // A blank line inside any cue text no longer cuts the cue when it is written as SRT.
  assert.equal(parseSubtitles(serializeSrt([{ start: 0, end: 1000, text: 'a\n\nb' }]))[0].text, 'a\nb');
});

test('TTML: unclosed <p> tags are scanned once, not once per tag', () => {
  const t0 = Date.now();
  assert.deepEqual(parseTtml(`<tt>${'<p>x'.repeat(80000)}</tt>`), []);
  assert.ok(Date.now() - t0 < 1000, `took ${Date.now() - t0} ms`);
});

test('captions: pretty-printed json3 with a long header is still json3', () => {
  const header = { wireMagic: 'pb3', pens: [{}, { bAttr: 1 }], wsWinStyles: [{}, { juJustifCode: 0 }], wpWinPositions: [{}, { apPoint: 1 }, { apPoint: 7 }] };
  const doc = JSON.stringify({ ...header, events: [{ tStartMs: 1000, dDurationMs: 1500, segs: [{ utf8: 'Hallo Welt' }] }] }, null, 2);
  const withoutMagic = JSON.stringify({ pens: [{}, {}, {}, {}, {}, {}, {}, {}, {}, {}], wpWinPositions: Array(12).fill({ apPoint: 1 }), events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'x' }] }] }, null, 2);
  assert.ok(withoutMagic.indexOf('"events"') > 400);
  assert.equal(sniffFormat(doc), 'json3');
  assert.equal(sniffFormat(withoutMagic), 'json3');
  assert.equal(captionCues(doc)[0].text, 'Hallo Welt');
});

test('backup restore never points Anki or OpenPronounce at another computer', () => {
  const backup = {
    format: BACKUP_FORMAT,
    settings: { ankiUrl: 'https://evil.example', openPronounceUrl: 'http://192.0.2.1:8000', ankiDeck: 'Deutsch' },
  };
  const defaults = { ankiUrl: 'http://127.0.0.1:8765', openPronounceUrl: 'http://localhost:8000', ankiDeck: '' };
  const merged = mergeBackup({ settings: { ...defaults } }, backup, defaults);
  assert.equal(merged.settings.ankiUrl, defaults.ankiUrl);
  assert.equal(merged.settings.openPronounceUrl, defaults.openPronounceUrl);
  assert.equal(merged.settings.ankiDeck, 'Deutsch'); // ordinary settings still come back
  const local = mergeBackup({ settings: { ...defaults } }, { format: BACKUP_FORMAT, settings: { ankiUrl: 'http://localhost:9999' } }, defaults);
  assert.equal(local.settings.ankiUrl, 'http://localhost:9999');
});

test('addon vocabulary: a damaged file is never overwritten by the next save', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sll-vocab-'));
  try {
    const store = createVocabStore(dir);
    store.save('u', { word: 'a', translation: 'x' });
    store.save('u', { word: 'b', translation: 'y' });
    const file = path.join(dir, 'vocab', 'u.json');
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, -5));
    assert.throws(() => store.save('u', { word: 'c', translation: 'z' }), /damaged/);
    assert.equal(fs.readFileSync(file, 'utf8'), text.slice(0, -5));
    assert.deepEqual(createVocabStore(dir).list('nobody'), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('addon server: other websites cannot use it as a proxy; Stremio and its own pages can', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sll-cors-'));
  const fetched = [];
  const app = createApp({
    translate: async (texts) => texts,
    fetchJson: async () => ({ subtitles: [] }),
    fetchText: async (url) => {
      fetched.push(url);
      return '1\n00:00:01,000 --> 00:00:02,000\nHallo\n';
    },
    subtitleAddons: ['https://subs.example'],
    dataDir,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cfg = encodeConfig({ learn: 'deu', native: 'por' });
  const get = (p, headers = {}) => fetch(`${base}${p}`, { headers });
  try {
    const evil = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' };
    assert.equal((await get(`/${cfg}/api/transcript?src=${encodeURIComponent('https://subs.example/a.srt')}`, evil)).status, 403);
    // no-cors requests carry no Origin, but the browser still says they are cross-site.
    assert.equal((await get(`/${cfg}/track/dual.srt?src=https%3A%2F%2Fsubs.example%2Fa.srt`, { 'sec-fetch-site': 'cross-site' })).status, 403);
    const preflight = await fetch(`${base}/${cfg}/api/captions`, { method: 'OPTIONS', headers: evil });
    assert.equal(preflight.status, 403);
    assert.equal(preflight.headers.get('access-control-allow-private-network'), null);
    assert.equal(fetched.length, 0);

    const stremio = { origin: 'https://web.stremio.com', 'sec-fetch-site': 'cross-site' };
    assert.equal((await get(`/${cfg}/track/dual.srt?src=${encodeURIComponent('https://subs.example/a.srt')}`, stremio)).status, 200);
    const ok = await fetch(`${base}/${cfg}/track/dual.srt`, { method: 'OPTIONS', headers: stremio });
    assert.equal(ok.headers.get('access-control-allow-private-network'), 'true');
    // The Stremio apps (no browser headers at all) and the manifest keep working.
    assert.equal((await get(`/${cfg}/track/dual.srt?src=${encodeURIComponent('https://subs.example/a.srt')}`)).status, 200);
    assert.equal((await get('/manifest.json', evil)).status, 200);
    // Never a download from the local network for a caller.
    assert.equal((await get(`/${cfg}/api/transcript?src=${encodeURIComponent('http://192.168.1.1/')}`)).status, 400);
    assert.equal((await get(`/${cfg}/track/dual.srt?src=${encodeURIComponent('http://localhost:8080/x.srt')}`)).status, 400);
  } finally {
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
