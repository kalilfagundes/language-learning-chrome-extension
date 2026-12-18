import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { encodeConfig } from '../src/config.js';

const SOURCE_SRT = `1
00:00:01,000 --> 00:00:02,000
Hello there.
`;

// Fake upstream Stremio addons (subtitle provider + a stream provider).
const UPSTREAM = {
  'https://subs.example/subtitles/movie/tt0111161.json': {
    subtitles: [
      { id: 'a', url: 'https://subs.example/file/a.srt', lang: 'eng' },
      { id: 'b', url: 'https://subs.example/file/b.srt', lang: 'por' },
    ],
  },
  'https://streams.example/stream/movie/tt0111161.json': {
    streams: [
      { name: 'RD 1080p', title: 'Movie.1080p.mkv', url: 'https://cdn.example/movie.mp4' },
      { name: 'Torrent', title: 'Movie (p2p)', infoHash: 'abc' },
    ],
  },
};
const FILES = { 'https://subs.example/file/a.srt': SOURCE_SRT };

const translateCalls = [];
const deps = {
  translate: async (texts, from, to) => {
    translateCalls.push({ texts, from, to });
    return texts.map((t) => `${to}:${t}`);
  },
  fetchJson: async (url) => {
    if (!(url in UPSTREAM)) throw new Error(`unexpected upstream ${url}`);
    return UPSTREAM[url];
  },
  fetchText: async (url) => {
    if (!(url in FILES)) throw new Error(`unexpected file ${url}`);
    return FILES[url];
  },
  subtitleAddons: ['https://subs.example'],
  speech: async (text, lang) => Buffer.from(`mp3:${lang}:${text}`),
};

let server;
let base;
let dataDir;
const cfg = encodeConfig({ learn: 'eng', native: 'por', user: 'u1', streams: ['https://streams.example'] });

function startApp() {
  return new Promise((resolve) => {
    const s = http.createServer(createApp({ ...deps, dataDir }));
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sll-'));
  server = await startApp();
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const getJson = async (p, init) => {
  const r = await fetch(base + p, init);
  return { status: r.status, body: await r.json() };
};

test('unconfigured manifest asks Stremio to open the configure page', async () => {
  const { body } = await getJson('/manifest.json');
  assert.equal(body.behaviorHints.configurable, true);
  assert.equal(body.behaviorHints.configurationRequired, true);
});

test('configured manifest offers subtitles and learning streams for movies and series', async () => {
  const { status, body } = await getJson(`/${cfg}/manifest.json`);
  assert.equal(status, 200);
  assert.deepEqual(body.resources.sort(), ['stream', 'subtitles']);
  assert.deepEqual(body.types.sort(), ['movie', 'series']);
  assert.equal(body.behaviorHints.configurationRequired, false);
});

test('subtitles lists three learning tracks per source file in the learned language', async () => {
  const { body } = await getJson(`/${cfg}/subtitles/movie/tt0111161.json`);
  const tracks = body.subtitles;
  assert.equal(tracks.length, 3, 'one eng source × (bilingual, sentences, annotated); por source ignored');
  for (const t of tracks) {
    assert.ok(t.url.startsWith(`${base}/${cfg}/track/`), t.url);
    assert.ok(t.url.includes(encodeURIComponent('https://subs.example/file/a.srt')));
    assert.ok(t.id && t.lang);
  }
});

test('a bilingual track is the source file with each line translated into the native language', async () => {
  const { body } = await getJson(`/${cfg}/subtitles/movie/tt0111161.json`);
  const dual = body.subtitles.find((t) => t.url.includes('/track/dual.srt'));
  const r = await fetch(dual.url);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), `1\n00:00:01,000 --> 00:00:02,000\nHello there.\n<i>pt:Hello there.</i>\n`);
  const { from, to } = translateCalls.at(-1);
  assert.deepEqual({ from, to }, { from: 'en', to: 'pt' });
});

const postJson = (p, body, method = 'POST') =>
  getJson(p, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('saved words are listed back, survive a restart, and can be deleted', async () => {
  const saved = await postJson(`/${cfg}/api/vocab`, { word: 'There', translation: 'lá', context: 'Hello there.' });
  assert.equal(saved.status, 201);

  const { body } = await getJson(`/${cfg}/api/vocab`);
  assert.deepEqual(body.words.map((w) => [w.word, w.translation, w.context]), [['there', 'lá', 'Hello there.']]);

  // A fresh app instance over the same data directory still has the word.
  const second = await startApp();
  const r = await fetch(`http://127.0.0.1:${second.address().port}/${cfg}/api/vocab`).then((x) => x.json());
  second.close();
  assert.equal(r.words.length, 1);

  // Another user does not see it.
  const other = encodeConfig({ learn: 'eng', native: 'por', user: 'u2' });
  assert.equal((await getJson(`/${other}/api/vocab`)).body.words.length, 0);

  await getJson(`/${cfg}/api/vocab/there`, { method: 'DELETE' });
  assert.equal((await getJson(`/${cfg}/api/vocab`)).body.words.length, 0);
});

test('reviewing a saved word stores its new schedule', async () => {
  await postJson(`/${cfg}/api/vocab`, { word: 'gorgeous', translation: 'lindo' });
  const { body } = await postJson(`/${cfg}/api/vocab/gorgeous/review`, { grade: 4 });
  assert.equal(body.word.reps, 1);
  assert.equal(body.word.state, 'learning'); // FSRS-6: "good" on a new card → 10-minute learning step
  const list = (await getJson(`/${cfg}/api/vocab`)).body.words;
  assert.equal(list.find((w) => w.word === 'gorgeous').reps, 1);
  await getJson(`/${cfg}/api/vocab/gorgeous`, { method: 'DELETE' });
});

test('the saved-words track glosses words from the vocabulary book', async () => {
  await postJson(`/${cfg}/api/vocab`, { word: 'hello', translation: 'olá' });
  const { body } = await getJson(`/${cfg}/subtitles/movie/tt0111161.json`);
  const annotated = body.subtitles.find((t) => t.url.includes('/track/annotated.srt'));
  const text = await fetch(annotated.url).then((r) => r.text());
  assert.match(text, /<font color="#ffd54f">Hello<\/font> <i>\(olá\)<\/i> there\./);
  await getJson(`/${cfg}/api/vocab/hello`, { method: 'DELETE' });
});

test('vocabulary exports as an Anki-importable CSV', async () => {
  await postJson(`/${cfg}/api/vocab`, { word: 'hello', translation: 'olá', context: 'Hello, "friend".' });
  const r = await fetch(`${base}/${cfg}/api/vocab.csv`);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.equal(await r.text(), 'hello,olá,"Hello, ""friend""."\n');
  await getJson(`/${cfg}/api/vocab/hello`, { method: 'DELETE' });
});

test('streams: direct links from the configured stream addon open the Learning Player; p2p ones are skipped', async () => {
  const { body } = await getJson(`/${cfg}/stream/movie/tt0111161.json`);
  const learn = body.streams.filter((s) => s.externalUrl?.includes('video='));
  assert.equal(learn.length, 1);
  const player = new URL(learn[0].externalUrl);
  assert.equal(player.origin + player.pathname, `${base}/player.html`);
  const params = new URLSearchParams(player.hash.slice(1));
  assert.equal(params.get('video'), 'https://cdn.example/movie.mp4');
  assert.equal(params.get('cfg'), cfg);
  assert.equal(params.get('id'), 'tt0111161');
  assert.match(learn[0].title, /Movie\.1080p\.mkv/);
  // Plus one transcript-only entry that works without any stream addon.
  assert.ok(body.streams.some((s) => s.externalUrl && !s.externalUrl.includes('video=')));
});

test('translate endpoint translates a word or phrase from the learned into the native language', async () => {
  const { body } = await getJson(`/${cfg}/api/translate?q=${encodeURIComponent('go home')}`);
  assert.equal(body.translation, 'pt:go home');
});

test('player API lists source subtitles and returns a timed bilingual transcript', async () => {
  const list = await getJson(`/${cfg}/api/sources/movie/tt0111161`);
  assert.deepEqual(list.body.sources.map((s) => s.url), ['https://subs.example/file/a.srt']);

  const t = await getJson(`/${cfg}/api/transcript?mode=dual&src=${encodeURIComponent('https://subs.example/file/a.srt')}`);
  assert.deepEqual(t.body.cues, [{ start: 1000, end: 2000, text: 'Hello there.', translation: 'pt:Hello there.' }]);
});

test('tts endpoint returns audio spoken in the learned language, not the native one', async () => {
  const r = await fetch(`${base}/${cfg}/api/tts?q=${encodeURIComponent('gorgeous')}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), 'mp3:en:gorgeous');
});

test('allows https pages like web.stremio.com to call the local addon (Private Network Access preflight)', async () => {
  const r = await fetch(`${base}/${cfg}/api/translate?q=hi`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://web.stremio.com',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Private-Network': 'true',
    },
  });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-private-network'), 'true');
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
});

test('episode words endpoint lists the subtitle words worth studying, translated', async () => {
  const { status, body } = await getJson(`/${cfg}/api/episode-words?src=${encodeURIComponent('https://subs.example/file/a.srt')}`);
  assert.equal(status, 200);
  // "Hello there." → "hello" is kept, "there" is a common word.
  assert.deepEqual(body.words, [{ word: 'hello', count: 1, example: 'Hello there.', translation: 'pt:hello' }]);
});

test('captions posted by a video page (YouTube) feed the transcript and episode words, like the extension background', async () => {
  const src = 'yt:vid12345678:de::';
  const raw = JSON.stringify({ events: [{ tStartMs: 1000, dDurationMs: 1500, segs: [{ utf8: 'Hello there.' }] }] });
  const missing = await fetch(`${base}/${cfg}/api/transcript?src=${encodeURIComponent(src)}`);
  assert.equal(missing.status, 500, 'nothing posted yet');
  const post = await fetch(`${base}/${cfg}/api/captions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src, raw }) });
  assert.equal(post.status, 200);
  const { cues } = await (await fetch(`${base}/${cfg}/api/transcript?src=${encodeURIComponent(src)}`)).json();
  assert.deepEqual(cues.map((c) => [c.start, c.end, c.text, c.translation]), [[1000, 2500, 'Hello there.', 'pt:Hello there.']]);
  const words = await fetch(`${base}/${cfg}/api/episode-words?src=${encodeURIComponent(src)}`);
  assert.equal(words.status, 200);
  const bad = await fetch(`${base}/${cfg}/api/captions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src: 'https://x/y.srt', raw }) });
  assert.equal(bad.status, 400, 'only page sources are accepted');
});

test('dev videos are served in byte ranges (Chrome seeks in mp4 files that way)', async () => {
  const res = await fetch(`${base}/dev-tone.mp4`, { headers: { Range: 'bytes=0-99' } });
  if (res.status === 404) return; // no public dir in this test setup
  assert.equal(res.status, 206);
  assert.equal((await res.arrayBuffer()).byteLength, 100);
});

test('when every subtitle provider fails, the error is reported instead of an empty list Stremio would cache', async () => {
  const subs = await fetch(`${base}/${cfg}/subtitles/movie/tt0000001.json`);
  assert.notEqual(subs.status, 200);
  const api = await fetch(`${base}/${cfg}/api/sources/movie/tt0000001`);
  assert.notEqual(api.status, 200);
  assert.match((await api.json()).error || '', /unexpected upstream/);
});
