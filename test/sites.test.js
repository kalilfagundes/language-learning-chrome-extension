import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteFor, siteVideo, baseLanguage, learningTracks, siteSourceId } from '../src/sites.js';

const at = (url) => {
  const u = new URL(url);
  return { hostname: u.hostname, pathname: u.pathname, search: u.search };
};

test('each site names its video from the URL', () => {
  assert.deepEqual(siteVideo(at('https://www.netflix.com/watch/81234567?trackId=1')), { site: 'netflix', name: 'Netflix', id: '81234567' });
  assert.equal(siteVideo(at('https://www.netflix.com/browse')), null, 'not a video page');
  assert.equal(siteVideo(at('https://www.disneyplus.com/pt-br/video/0f5c-77aa')).id, '0f5c-77aa');
  assert.equal(siteVideo(at('https://www.disneyplus.com/play/abc-123')).id, 'abc-123');
  assert.equal(siteVideo(at('https://play.max.com/video/watch/aaa-111/bbb-222')).id, 'aaa-111/bbb-222');
  assert.equal(siteVideo(at('https://www.primevideo.com/detail/0ABCDEF/ref=x')).id, '0ABCDEF');
  assert.equal(siteVideo(at('https://www.coursera.org/learn/ml/lecture/xyz/intro')).id, 'ml/xyz');
  assert.equal(siteVideo(at('https://www.udemy.com/course/react/learn/lecture/123456#overview')).id, 'react/123456');
  assert.equal(siteVideo(at('https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity')).id, 'sir_ken_robinson_do_schools_kill_creativity');
  assert.equal(siteVideo(at('https://vimeo.com/76979871')).id, '76979871');
  assert.equal(siteVideo(at('https://www.bilibili.com/video/BV1xx411c7mD?p=2')).id, 'BV1xx411c7mD:2');
  assert.equal(siteVideo(at('https://www.bilibili.com/pt/video/BV19g1vzHEMb/')).id, 'BV19g1vzHEMb', 'localised path');
  assert.equal(siteVideo(at('https://courses.edx.org/xblock/block-v1:x+type@video+block@1')).site, 'edx', 'edX video iframe');
  assert.equal(siteVideo(at('https://www.zdf.de/play/serien/the-summer-i-turned-pretty-100/sommernaechte-100')).id, 'sommernaechte-100');
  assert.equal(siteVideo(at('https://www.zdf.de/video/dokus/terra-x-112/terra-x-das-leben-der-eisberege-doku-100')).id, 'terra-x-das-leben-der-eisberege-doku-100', 'old /video/ links');
  assert.equal(siteVideo(at('https://www.zdf.de/play/serien/the-summer-i-turned-pretty-100')), null, 'a show page is not a video');
  assert.equal(siteFor('example.com'), null);
});

test('track languages in any of the forms sites use', () => {
  for (const code of ['de', 'de-DE', 'deu', 'ger', 'German', 'Deutsch', 'German (CC)']) assert.equal(baseLanguage(code), 'de', code);
  assert.equal(baseLanguage('pt-BR'), 'pt');
  assert.equal(baseLanguage('he'), 'iw');
  assert.equal(baseLanguage('nb-NO'), 'no');
});

test('learning tracks: full subtitles, then closed captions, forced-only last', () => {
  const tracks = [
    { lang: 'de', label: 'Deutsch [Forced]', forced: true },
    { lang: 'en', label: 'English' },
    { lang: 'de', label: 'Deutsch (CC)', sdh: true },
    { lang: 'de-DE', label: 'Deutsch' },
  ];
  assert.deepEqual(learningTracks(tracks, 'de').map((t) => t.label), ['Deutsch', 'Deutsch (CC)', 'Deutsch [Forced]']);
  assert.deepEqual(learningTracks(tracks, 'ja'), []);
  assert.equal(siteSourceId('udemy', 'react/123', 0), 'site:udemy:react%2F123:0');
});
