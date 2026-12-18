import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAudioRing, encodeWav, resample } from '../src/audio-clip.js';

// A 1 kHz-sample-rate "video" makes the numbers easy to read: block k covers video time [k, k+1) seconds.
const RATE = 1000;
const block = (value) => new Float32Array(RATE).fill(value);

test('cuts the samples of a subtitle line out of the recent audio, by video time', () => {
  const ring = createAudioRing({ sampleRate: RATE, seconds: 10 });
  for (let k = 0; k < 6; k++) ring.push(block(k / 10), k + 1); // block k ends at video time k+1
  const clip = ring.extract(2, 4); // the line from 2 s to 4 s
  assert.equal(clip.length, 2 * RATE);
  assert.equal(clip[0], Math.fround(0.2)); // first sample of block 2
  assert.equal(clip[clip.length - 1], Math.fround(0.3)); // last sample of block 3
});

test('returns null when the line was not heard recently (seeked away, or too long ago)', () => {
  const ring = createAudioRing({ sampleRate: RATE, seconds: 3 });
  for (let k = 0; k < 6; k++) ring.push(block(0.5), k + 1); // keeps only the last 3 s (video 3–6)
  assert.equal(ring.extract(0, 2), null, 'dropped from the ring');
  assert.equal(ring.extract(10, 12), null, 'not played yet');
  assert.ok(ring.extract(4, 6));
});

test('a seek backwards starts a fresh recording, so clips never mix two places of the film', () => {
  const ring = createAudioRing({ sampleRate: RATE, seconds: 10 });
  ring.push(block(0.1), 51);
  ring.push(block(0.2), 52);
  ring.push(block(0.9), 11); // jumped back to 10 s
  assert.equal(ring.extract(50, 52), null);
  assert.ok(ring.extract(10, 11));
});

test('silent audio (blocked by the browser) is not saved as a clip', () => {
  const ring = createAudioRing({ sampleRate: RATE, seconds: 10 });
  for (let k = 0; k < 3; k++) ring.push(block(0), k + 1);
  assert.equal(ring.extract(0, 3), null);
});

test('resamples to 16 kHz and encodes a playable mono 16-bit WAV', () => {
  const samples = resample(new Float32Array(48000).fill(0.5), 48000, 16000);
  assert.equal(samples.length, 16000);
  const wav = encodeWav(samples, 16000);
  const view = new DataView(wav.buffer);
  const text = (o, n) => String.fromCharCode(...wav.subarray(o, o + n));
  assert.equal(text(0, 4), 'RIFF');
  assert.equal(text(8, 4), 'WAVE');
  assert.equal(view.getUint16(22, true), 1, 'mono');
  assert.equal(view.getUint32(24, true), 16000, 'sample rate');
  assert.equal(view.getUint16(34, true), 16, 'bits per sample');
  assert.equal(view.getUint32(40, true), 16000 * 2, 'data size');
  assert.equal(view.getInt16(44, true), Math.round(0.5 * 32767));
});

test('maps video time to wall-clock time across pauses, for audio recorded from the whole tab', async () => {
  const { createPlayLog } = await import('../src/audio-clip.js');
  const log = createPlayLog();
  // Plays 100–104 s of the film from wall time 1000 s, pauses 30 s (auto-pause), then plays 104–106.
  for (let k = 0; k <= 4; k++) log.record(1000 + k, 100 + k, true);
  log.record(1034, 104, false); // still paused at 104
  for (let k = 0; k <= 2; k++) log.record(1034 + k, 104 + k, true);
  assert.equal(log.toWall(101.5), 1001.5);
  assert.equal(log.toWall(105), 1035, 'after the pause, the latest playthrough');
  assert.deepEqual(log.range(101, 103), [1001, 1003]);
  assert.equal(log.range(103, 105), null, 'a line cut by a pause cannot be taken from one stretch of tab audio');
  assert.equal(log.range(50, 52), null, 'never played');
});

test('the play log follows playback speed and forgets seeks', async () => {
  const { createPlayLog } = await import('../src/audio-clip.js');
  const log = createPlayLog();
  for (let k = 0; k <= 4; k++) log.record(2000 + k, 10 + 2 * k, true); // 2x speed
  assert.equal(log.toWall(13), 2001.5);
  log.record(2005, 500, true); // seek forward
  log.record(2006, 501, true);
  assert.equal(log.toWall(500.5), 2005.5);
  assert.equal(log.toWall(13), 2001.5, 'older stretch still known');
});

test('a line paused in the middle is put back together from the pieces before and after the pause', async () => {
  const { createPlayLog } = await import('../src/audio-clip.js');
  const log = createPlayLog();
  for (let k = 0; k <= 4; k++) log.record(1000 + k, 100 + k, true); // plays 100–104
  log.record(1034, 104, false); // paused 30 s at 104 (hovering a word)
  for (let k = 0; k <= 2; k++) log.record(1034 + k, 104 + k, true); // resumes 104–106
  assert.deepEqual(log.segments(103, 105), [[1003, 1004], [1034, 1035]]);
  assert.deepEqual(log.segments(101, 103), [[1001, 1003]], 'no pause: one piece');
  assert.equal(log.segments(103, 108), null, 'not played to the end yet');
  assert.equal(log.segments(90, 101), null, 'start never played');
});
