import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesLanguage, translatorCode } from '../src/languages.js';

test('subtitles tagged with either ISO 639-2 code (deu / ger) count as the language being learned', () => {
  assert.ok(matchesLanguage('deu', 'ger'), 'OpenSubtitles now sends deu');
  assert.ok(matchesLanguage('ger', 'ger'));
  assert.ok(matchesLanguage('fra', 'fre'));
  assert.ok(matchesLanguage('nld', 'dut'));
  assert.ok(matchesLanguage('ces', 'cze'));
  assert.ok(matchesLanguage('ell', 'gre'));
  assert.ok(matchesLanguage('ron', 'rum'));
  assert.ok(matchesLanguage('pob', 'por'), 'Brazilian files count for Portuguese');
  assert.ok(!matchesLanguage('deu', 'eng'));
  assert.ok(!matchesLanguage('hrv', 'ger'));
  assert.equal(translatorCode('deu'), 'de');
});
