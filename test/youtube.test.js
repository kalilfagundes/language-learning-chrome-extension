import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  youtubeVideoId,
  youtubeSourceId,
  parseYouTubeSourceId,
  youtubeSources,
  youtubeCaptionUrl,
  parseYouTubeTimedText,
} from '../src/youtube.js';

test('watch and live pages have a video id; other pages do not', () => {
  assert.equal(youtubeVideoId({ pathname: '/watch', search: '?v=iG9CE55wbtY&t=30s' }), 'iG9CE55wbtY');
  assert.equal(youtubeVideoId({ pathname: '/live/abcdefghijk', search: '' }), 'abcdefghijk');
  assert.equal(youtubeVideoId({ pathname: '/', search: '' }), null);
  assert.equal(youtubeVideoId({ pathname: '/shorts/abcdefghijk', search: '' }), null);
  assert.equal(youtubeVideoId({ pathname: '/watch', search: '' }), null);
});

test('source ids round-trip', () => {
  const id = youtubeSourceId({ videoId: 'iG9CE55wbtY', lang: 'pt-BR', kind: 'asr' });
  assert.deepEqual(parseYouTubeSourceId(id), { videoId: 'iG9CE55wbtY', lang: 'pt-BR', kind: 'asr', tlang: '' });
  assert.equal(parseYouTubeSourceId('https://subs5.strem.io/x.srt'), null);
});

const meta = {
  tracks: [
    { lang: 'en', kind: 'asr', name: 'English (auto-generated)', translatable: true },
    { lang: 'en', kind: '', name: 'English', translatable: true },
    { lang: 'de-DE', kind: 'asr', name: 'German (auto-generated)', translatable: true },
    { lang: 'de', kind: '', name: 'German', translatable: true },
    { lang: 'fr', kind: '', name: 'French', translatable: true },
  ],
  translationLanguages: [{ lang: 'de', name: 'German' }, { lang: 'ja', name: 'Japanese' }],
};

test('tracks in the language being learned come first, written before auto-generated', () => {
  const list = youtubeSources('vid', meta, 'de', 'German');
  assert.deepEqual(list.map((s) => s.label), ['German', 'German (auto-generated)']);
  assert.equal(list[0].url, 'yt:vid:de::');
  assert.equal(list[1].url, 'yt:vid:de-DE:asr:');
});

test('with no track in that language, YouTube translates a written one (English preferred)', () => {
  const list = youtubeSources('vid', meta, 'ja', 'Japanese');
  assert.equal(list.length, 1);
  assert.deepEqual(parseYouTubeSourceId(list[0].url), { videoId: 'vid', lang: 'en', kind: '', tlang: 'ja' });
  assert.match(list[0].label, /YouTube translation/);
  assert.deepEqual(youtubeSources('vid', meta, 'ko', 'Korean'), [], 'not offered by YouTube');
  assert.deepEqual(youtubeSources('vid', { tracks: [] }, 'de'), []);
});

test('Hebrew matches whether it is called iw or he', () => {
  const list = youtubeSources('vid', { tracks: [{ lang: 'iw', kind: '', name: 'Hebrew' }] }, 'he');
  assert.equal(list.length, 1);
});

test('the caption URL reuses the player request (its token) for another language', () => {
  const player = 'https://www.youtube.com/api/timedtext?v=vid&lang=en&kind=asr&pot=TOKEN&potc=1&fmt=srv3&tlang=fr';
  const u = new URL(youtubeCaptionUrl(player, { lang: 'de' }));
  assert.equal(u.searchParams.get('lang'), 'de');
  assert.equal(u.searchParams.get('pot'), 'TOKEN');
  assert.equal(u.searchParams.get('fmt'), 'json3');
  assert.equal(u.searchParams.has('kind'), false);
  assert.equal(u.searchParams.has('tlang'), false);
  const t = new URL(youtubeCaptionUrl(player, { lang: 'en', kind: 'asr', tlang: 'ja' }));
  assert.equal(t.searchParams.get('kind'), 'asr');
  assert.equal(t.searchParams.get('tlang'), 'ja');
});

test('json3 captions become cues', () => {
  const cues = parseYouTubeTimedText({
    events: [
      { tStartMs: 0, dDurationMs: 7000, segs: [{ utf8: 'Übersetzung: Jens\nLektorat: Matthias' }] },
      { tStartMs: 27299, dDurationMs: 2618, segs: [{ utf8: 'Guten Morgen. Wie geht es Ihnen?' }] },
      { tStartMs: 30000, dDurationMs: 10 }, // window definition, no text
    ],
  });
  assert.deepEqual(cues, [
    { start: 0, end: 7000, text: 'Übersetzung: Jens\nLektorat: Matthias' },
    { start: 27299, end: 29917, text: 'Guten Morgen. Wie geht es Ihnen?' },
  ]);
});

test('auto-generated rolling lines end when the next one begins; append events are dropped', () => {
  const cues = parseYouTubeTimedText(
    JSON.stringify({
      events: [
        { tStartMs: 1000, dDurationMs: 5000, segs: [{ utf8: 'so' }, { utf8: ' today', tOffsetMs: 400 }] },
        { tStartMs: 3000, dDurationMs: 10, aAppend: 1, segs: [{ utf8: '\n' }] },
        { tStartMs: 3000, dDurationMs: 4000, segs: [{ utf8: 'we talk' }] },
        { tStartMs: 3500, dDurationMs: 100, segs: [{ utf8: ' \n ' }] },
      ],
    }),
  );
  assert.deepEqual(cues, [
    { start: 1000, end: 3000, text: 'so today' },
    { start: 3000, end: 7000, text: 'we talk' },
  ]);
});
