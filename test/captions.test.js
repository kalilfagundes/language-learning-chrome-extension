import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionCues, sniffFormat, isPageSource } from '../src/captions.js';

test('the format of a subtitle file is recognised from its content', () => {
  assert.equal(sniffFormat('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHallo'), 'vtt');
  assert.equal(sniffFormat('﻿<?xml version="1.0"?><tt>'), 'ttml');
  assert.equal(sniffFormat('{"wireMagic":"pb3","events":[]}'), 'json3');
  assert.equal(sniffFormat('{"font_size":0.4,"body":[]}'), 'bilibili');
});

test('every format becomes the same cues', () => {
  const want = [{ start: 1000, end: 2500, text: 'Hallo' }];
  assert.deepEqual(captionCues('WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHallo'), want);
  assert.deepEqual(captionCues('<tt><body><p begin="00:00:01.000" end="00:00:02.500">Hallo</p></body></tt>'), want);
  assert.deepEqual(captionCues('{"events":[{"tStartMs":1000,"dDurationMs":1500,"segs":[{"utf8":"Hallo"}]}]}'), want);
  assert.deepEqual(captionCues('{"body":[{"from":1,"to":2.5,"content":"Hallo"}]}'), want);
  assert.deepEqual(captionCues('[{"start":1,"end":2.5,"text":"Hallo"}]', 'json'), want);
  assert.deepEqual(captionCues('{"start":[1000],"end":[2500],"text":["Hallo"]}'), want); // edX
});

test('WebVTT from streaming sites: times without hours, cue settings and escapes', () => {
  const vtt = 'WEBVTT\n\n01:02.500 --> 01:04.000 position:50% line:85%\n&lrm;Tom &amp; Jerry\n\n1:00:00.000 --> 1:00:01.000\nEnde';
  assert.deepEqual(captionCues(vtt), [
    { start: 62500, end: 64000, text: 'Tom & Jerry' },
    { start: 3600000, end: 3601000, text: 'Ende' },
  ]);
});

test('only page sources need the copy sent by the page', () => {
  assert.ok(isPageSource('yt:vid:de::'));
  assert.ok(isPageSource('site:netflix:123:de'));
  assert.ok(!isPageSource('https://subs5.strem.io/x.srt'));
});
