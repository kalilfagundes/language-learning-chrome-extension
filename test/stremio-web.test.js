import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlayerHash } from '../extension/overlay/stremio-web.js';

test('reads type and episode id from a Stremio Web player URL', () => {
  const hash =
    '#/player/eAEBYgCd%2F3siaW5mb0hhc2giOiJhYmMifQ/https%3A%2F%2Ftorrentio.strem.fun%2Fmanifest.json/' +
    'https%3A%2F%2Fv3-cinemeta.strem.io%2Fmanifest.json/series/tt0903747/tt0903747%3A1%3A1';
  assert.deepEqual(parsePlayerHash(hash), { type: 'series', id: 'tt0903747', videoId: 'tt0903747:1:1' });
});

test('movies use the meta id as the video id; non-player pages return null', () => {
  const hash = '#/player/abc/https%3A%2F%2Fa%2Fmanifest.json/https%3A%2F%2Fb%2Fmanifest.json/movie/tt0111161/tt0111161';
  assert.deepEqual(parsePlayerHash(hash), { type: 'movie', id: 'tt0111161', videoId: 'tt0111161' });
  assert.equal(parsePlayerHash('#/player/abc'), null, 'a stream opened without meta info has nothing to look up');
  assert.equal(parsePlayerHash('#/discover'), null);
});

test('also reads the player URL of the older Stremio v4 web shell (app.strem.io)', () => {
  const hash = '#/player/series/tt0903747/tt0903747%3A1%3A1/eyJ1cmwiOiJodHRwczovL2NkbiJ9';
  assert.deepEqual(parsePlayerHash(hash), { type: 'series', id: 'tt0903747', videoId: 'tt0903747:1:1' });
  assert.deepEqual(parsePlayerHash('#/player/movie/tt0111161/tt0111161/abc'), { type: 'movie', id: 'tt0111161', videoId: 'tt0111161' });
});
