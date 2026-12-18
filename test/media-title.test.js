import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMediaTitle } from '../src/media-title.js';

// Shapes from https://v3-cinemeta.strem.io/meta/<type>/<id>.json
const MOVIE = { type: 'movie', name: 'The Shawshank Redemption', year: '1994', releaseInfo: '1994' };
const SERIES = {
  type: 'series',
  name: 'Breaking Bad',
  releaseInfo: '2008–2013',
  videos: [
    { id: 'tt0903747:1:1', season: 1, episode: 1, name: 'Pilot' },
    { id: 'tt0903747:2:3', season: 2, episode: 3, name: 'Bit by a Dead Bee' },
    { id: 'tt0903747:5:9', season: 5, episode: 9, name: 'Episode 9' },
  ],
};

test('a film is shown with its year', () => {
  assert.equal(formatMediaTitle(MOVIE, 'tt0111161'), 'The Shawshank Redemption (1994)');
});

test('an episode is shown as series · SxxEyy · episode title', () => {
  assert.equal(formatMediaTitle(SERIES, 'tt0903747:1:1'), 'Breaking Bad · S01E01 · Pilot');
  assert.equal(formatMediaTitle(SERIES, 'tt0903747:2:3'), 'Breaking Bad · S02E03 · Bit by a Dead Bee');
});

test('placeholder episode names are left out, and unknown episodes still get SxxEyy from the id', () => {
  assert.equal(formatMediaTitle(SERIES, 'tt0903747:5:9'), 'Breaking Bad · S05E09');
  assert.equal(formatMediaTitle(SERIES, 'tt0903747:6:1'), 'Breaking Bad · S06E01');
});

test('no metadata means no title (the caller keeps its fallback)', () => {
  assert.equal(formatMediaTitle(null, 'tt1'), null);
  assert.equal(formatMediaTitle({}, 'tt1'), null);
});
