import { test } from 'node:test';
import assert from 'node:assert/strict';
import { romanize } from '../src/romanize.js';

test('Korean is romanized syllable by syllable (Revised Romanization)', () => {
  assert.equal(romanize('안녕하세요', 'ko'), 'annyeonghaseyo');
  assert.equal(romanize('사랑해요!', 'ko'), 'saranghaeyo!');
  assert.equal(romanize('김치 주세요', 'ko'), 'gimchi juseyo');
});

test('Japanese kana become Hepburn romaji (small tsu doubles, ya/yu/yo combine, ー lengthens)', () => {
  assert.equal(romanize('ありがとう', 'ja'), 'arigatou');
  assert.equal(romanize('きょうは', 'ja'), 'kyouha');
  assert.equal(romanize('ちょっと まって', 'ja'), 'chotto matte');
  assert.equal(romanize('コーヒー', 'ja'), 'koohii');
});

test('languages without a local romanizer return null (Chinese needs a dictionary)', () => {
  assert.equal(romanize('你好', 'zh-CN'), null);
  assert.equal(romanize('Hello', 'en'), null);
});
