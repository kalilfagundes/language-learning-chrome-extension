import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  netflixTracks, netflixWantVtt, primeTracks, bilibiliTracks, udemyTracks, edxTracks, vimeoTracks, zdfTracks,
  hlsSubtitleTracks, hlsSegmentUrls, joinVtt, dashTextTracks, isoDurationMs, shiftVtt,
} from '../src/streams.js';

test('Netflix: the manifest request asks for WebVTT and its tracks are read', () => {
  const req = { params: { profiles: ['playready-h264mpl30-dash', 'heaac-2-dash'] } };
  assert.ok(netflixWantVtt(req));
  assert.ok(req.params.profiles.includes('webvtt-lssdh-ios8'));
  assert.ok(!netflixWantVtt(req), 'added once');
  assert.ok(!netflixWantVtt({ profiles: ['something-else'] }), 'other JSON is left alone');

  const manifest = {
    result: {
      movieId: 81234567,
      timedtexttracks: [
        { language: 'de', languageDescription: 'Deutsch', rawTrackType: 'subtitles', ttDownloadables: { 'webvtt-lssdh-ios8': { urls: [{ url: 'https://x.nflxvideo.net/de.vtt' }] } } },
        { language: 'de', languageDescription: 'Deutsch [CC]', rawTrackType: 'closedcaptions', ttDownloadables: { 'webvtt-lssdh-ios8': { downloadUrls: { 1: 'https://x.nflxvideo.net/decc.vtt' } } } },
        { isNoneTrack: true, language: 'none' },
        { language: 'en', ttDownloadables: { 'dfxp-ls-sdh': {} } },
      ],
    },
  };
  assert.deepEqual(netflixTracks(manifest), {
    vid: '81234567',
    tracks: [
      { lang: 'de', label: 'Deutsch', sdh: false, forced: false, url: 'https://x.nflxvideo.net/de.vtt', format: 'vtt' },
      { lang: 'de', label: 'Deutsch [CC]', sdh: true, forced: false, url: 'https://x.nflxvideo.net/decc.vtt', format: 'vtt' },
    ],
  });
  assert.equal(netflixTracks({ hello: 1 }), null);
});

test('Prime Video, bilibili, Udemy and edX track lists', () => {
  const prime = primeTracks({
    playbackData: { result: { contentId: 'amzn1.dv.gti.1' } },
    timedTextUrls: { result: { subtitleUrls: [{ languageCode: 'de-de', displayName: 'Deutsch [CC]', type: 'sdh', format: 'TTMLv2', url: 'https://c/de.ttml2' }], forcedNarrativeUrls: [{ languageCode: 'de-de', displayName: 'Deutsch (Forced)', type: 'forced', url: 'https://c/f.ttml2' }] } },
  });
  assert.equal(prime.vid, 'amzn1.dv.gti.1');
  assert.deepEqual(prime.tracks.map((t) => [t.lang, t.sdh, t.forced, t.format]), [['de-de', true, false, 'ttml'], ['de-de', false, true, 'ttml']]);

  const bili = bilibiliTracks({ data: { bvid: 'BV1x', subtitle: { subtitles: [{ lan: 'ai-zh', lan_doc: '中文（自动生成）', ai_type: 1, subtitle_url: '//aisubtitle.hdslb.com/a.json' }] } } });
  assert.deepEqual(bili.tracks[0], { lang: 'zh', label: '中文（自动生成）', sdh: false, forced: false, auto: true, url: 'https://aisubtitle.hdslb.com/a.json', format: 'bilibili' });

  const udemy = udemyTracks({ id: 42, asset: { captions: [{ locale_id: 'de_DE', video_label: 'Deutsch [Auto]', source: 'auto', url: 'https://vtt-a1.udemycdn.com/a.vtt' }, { locale_id: 'de_DE', video_label: 'Deutsch', source: 'manual', url: 'https://vtt-a1.udemycdn.com/b.vtt' }] } });
  assert.deepEqual(udemy.tracks.map((t) => [t.lang, t.label]), [['de-DE', 'Deutsch'], ['de-DE', 'Deutsch [Auto]']]);

  const edx = edxTracks({ transcriptTranslationUrl: '/courses/x/xblock/y/handler/transcript/translation/__lang__', transcriptLanguages: { en: 'English', de: 'Deutsch' } }, 'https://courses.edx.org/xblock/z');
  assert.deepEqual(edx.tracks.map((t) => [t.lang, t.url]), [
    ['en', 'https://courses.edx.org/courses/x/xblock/y/handler/transcript/translation/en'],
    ['de', 'https://courses.edx.org/courses/x/xblock/y/handler/transcript/translation/de'],
  ]);
});

test('Disney+: subtitle renditions of the HLS master and the programme segments', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="sub-main",NAME="Deutsch",LANGUAGE="de",AUTOSELECT=YES,FORCED=NO,URI="r/composite_de_NORMAL.m3u8"',
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="sub-main",NAME="Deutsch [CC]",LANGUAGE="de",CHARACTERISTICS="public.accessibility.describes-music-and-sound",URI="r/composite_de_SDH.m3u8"',
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="sub-forced",NAME="Deutsch",LANGUAGE="de",FORCED=YES,URI="r/composite_de_FORCED.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="Deutsch",LANGUAGE="de",URI="a.m3u8"',
  ].join('\n');
  const tracks = hlsSubtitleTracks(master, 'https://vod.disney/ps01/x/ctr-all-complete.m3u8?a=1');
  assert.deepEqual(tracks.map((t) => [t.label, t.sdh, t.forced, t.playlist]), [
    ['Deutsch', false, false, 'https://vod.disney/ps01/x/r/composite_de_NORMAL.m3u8'],
    ['Deutsch [CC]', true, false, 'https://vod.disney/ps01/x/r/composite_de_SDH.m3u8'],
    ['Deutsch', false, true, 'https://vod.disney/ps01/x/r/composite_de_FORCED.m3u8'],
  ]);

  const playlist = ['#EXTM3U', '#EXTINF:6,', 'bumper/0.vtt', '#EXT-X-DISCONTINUITY', '#EXTINF:6,', 'main/0.vtt', '#EXTINF:6,', 'main/1.vtt', '#EXT-X-ENDLIST'].join('\n');
  assert.deepEqual(hlsSegmentUrls(playlist, 'https://vod.disney/r/de.m3u8'), ['https://vod.disney/r/main/0.vtt', 'https://vod.disney/r/main/1.vtt']);

  const joined = joinVtt(['WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000\n\n00:01.000 --> 00:02.000\nEins', 'WEBVTT\n\n00:07.000 --> 00:08.000\nZwei']);
  assert.equal(joined, 'WEBVTT\n\n\n00:01.000 --> 00:02.000\nEins\n\n\n00:07.000 --> 00:08.000\nZwei');
});

test('Max: text tracks of a DASH manifest, numbered segments per period', () => {
  const mpd = `<?xml version="1.0"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" mediaPresentationDuration="PT1M0S">
  <Period id="p0" start="PT0S">
    <AdaptationSet contentType="text" mimeType="text/vtt" lang="de">
      <Role schemeIdUri="urn:mpeg:dash:role:2011" value="subtitle"/>
      <Representation id="t-de" bandwidth="100">
        <SegmentTemplate media="t/$RepresentationID$/$Number%03d$.vtt" startNumber="1" timescale="1000">
          <SegmentTimeline><S t="0" d="10000" r="2"/></SegmentTimeline>
        </SegmentTemplate>
      </Representation>
    </AdaptationSet>
    <AdaptationSet contentType="video" mimeType="video/mp4"><Representation id="v"/></AdaptationSet>
  </Period>
  <Period id="p1" start="PT30S">
    <AdaptationSet contentType="text" mimeType="text/vtt" lang="de">
      <Role schemeIdUri="urn:mpeg:dash:role:2011" value="subtitle"/>
      <Representation id="t-de2"><SegmentTemplate media="u/$Number$.vtt" startNumber="0" duration="20" timescale="1"/></Representation>
    </AdaptationSet>
    <AdaptationSet contentType="text" mimeType="text/vtt" lang="de">
      <Role schemeIdUri="urn:mpeg:dash:role:2011" value="forced-subtitle"/>
      <Representation id="f"><BaseURL>forced.vtt</BaseURL></Representation>
    </AdaptationSet>
  </Period>
</MPD>`;
  const tracks = dashTextTracks(mpd, 'https://max.cdn/v/dash.mpd');
  assert.equal(tracks.length, 2);
  assert.deepEqual(tracks[0].parts, [
    { urls: ['https://max.cdn/v/t/t-de/001.vtt', 'https://max.cdn/v/t/t-de/002.vtt', 'https://max.cdn/v/t/t-de/003.vtt'], offset: 0 },
    { urls: ['https://max.cdn/v/u/0.vtt', 'https://max.cdn/v/u/1.vtt'], offset: 30000 },
  ]);
  assert.deepEqual([tracks[1].forced, tracks[1].parts], [true, [{ urls: ['https://max.cdn/v/forced.vtt'], offset: 30000 }]]);
  assert.equal(isoDurationMs('PT1H2M3.5S'), 3723500);
});

test('a period whose cues start at zero moves to the programme clock; one already on it stays', () => {
  assert.equal(shiftVtt('WEBVTT\n\n00:01.000 --> 00:02.500 line:90%\nHallo', 30000), 'WEBVTT\n\n00:00:31.000 --> 00:00:32.500 line:90%\nHallo');
  const already = 'WEBVTT\n\n00:00:31.000 --> 00:00:32.000\nHallo';
  assert.equal(shiftVtt(already, 30000), already);
});

test('Vimeo: text tracks of the player config, written ones before auto-generated', () => {
  const set = vimeoTracks(
    { video: { id: 76979871 }, request: { text_tracks: [{ lang: 'de', label: 'Deutsch (auto-generated)', kind: 'subtitles', url: '/texttrack/2.vtt?token=a' }, { lang: 'de', label: 'Deutsch', kind: 'captions', url: '/texttrack/1.vtt?token=b' }] } },
    'https://player.vimeo.com/video/76979871/config?h=x',
  );
  assert.equal(set.vid, '76979871');
  assert.deepEqual(set.tracks.map((t) => [t.label, t.sdh, t.auto, t.url]), [
    ['Deutsch', true, false, 'https://player.vimeo.com/texttrack/1.vtt?token=b'],
    ['Deutsch (auto-generated)', false, true, 'https://player.vimeo.com/texttrack/2.vtt?token=a'],
  ]);
});

test('Prime Video: what plays before the programme shifts its subtitles', () => {
  const set = primeTracks({
    playbackData: { result: { contentId: 'ep1' } },
    timedTextUrls: { result: { subtitleUrls: [{ languageCode: 'de-de', displayName: 'Deutsch', url: 'https://c/de.ttml2' }] } },
    vodPlaylistedPlaybackUrls: { result: { playbackUrls: { intraTitlePlaylist: [{ type: 'Recap', startMs: 0, endMs: 45000 }, { type: 'Intro', startMs: 45000, endMs: 50000 }, { type: 'Main', startMs: 50000, endMs: 3600000 }] } } },
  });
  assert.equal(set.lead, 50000);
  assert.equal(primeTracks({ timedTextUrls: { result: { subtitleUrls: [{ url: 'https://c/x' }] } } }).lead, 0);
});

test('ZDF: captions of the player PTMD, WebVTT kept over EBU-TT', () => {
  const base = 'https://utstreaming.zdf.de/mtt/zdf/26/12/x/5/';
  const set = zdfTracks({
    basename: 'x',
    captions: [
      { class: 'hoh', format: 'ebu-tt-d-basic-de', language: 'deu', uri: `${base}a_hoh_deu.xml` },
      { class: 'hoh', format: 'webvtt', language: 'deu', uri: `${base}a_hoh_deu.vtt` },
      { class: 'omu', format: 'ebu-tt-d-basic-de', language: 'deu', uri: `${base}a_omu_deu.xml` },
    ],
  });
  assert.deepEqual(set.tracks.map((t) => [t.lang, t.label, t.sdh, t.format, t.url]), [
    ['deu', 'deu · CC', true, 'vtt', `${base}a_hoh_deu.vtt`],
    ['deu', 'deu · OmU', false, 'ttml', `${base}a_omu_deu.xml`],
  ]);
  assert.equal(zdfTracks({ priorityList: [] }), null, 'no caption list');
});
