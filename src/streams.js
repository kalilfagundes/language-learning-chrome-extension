// Subtitle tracks announced by streaming and course sites, read from what their players download: Netflix's
// manifest, Prime Video's playback resources, Disney+'s HLS playlists, Max's DASH manifest, and the JSON of
// bilibili, Udemy and edX. Pure functions with no imports: build.js concatenates this into sites-main.js, which
// runs in the page's world and feeds them what it sees.
//
// A track: { lang, label, sdh, forced, url } for one file, or { ..., parts: [{ urls, offset }] } when the
// subtitles come in segments (HLS, DASH; offset in ms is added to the cue times of that part).
// A track list may carry `lead`: ms of video before the programme, to add to every cue (Prime Video).

const absUrl = (u, base) => {
  try {
    return new URL(u, base).href;
  } catch {
    return '';
  }
};

/** Netflix manifest (JSON.parse result): timedtexttracks with a WebVTT download, the profile asked for. */
export function netflixTracks(data) {
  const r = data?.result || data;
  const list = r?.timedtexttracks || r?.textTracks;
  if (!Array.isArray(list)) return null;
  const tracks = [];
  for (const t of list) {
    if (!t || t.isNoneTrack) continue;
    const dl = t.ttDownloadables?.['webvtt-lssdh-ios8'];
    const url = dl?.urls?.[0]?.url || Object.values(dl?.downloadUrls || {})[0];
    if (!url) continue;
    tracks.push({
      lang: t.language || t.bcp47 || '',
      label: t.languageDescription || t.language || '',
      sdh: t.rawTrackType === 'closedcaptions',
      forced: Boolean(t.isForcedNarrative),
      url,
      format: 'vtt',
    });
  }
  return { vid: r.movieId != null ? String(r.movieId) : null, tracks };
}

/** Adds Netflix's WebVTT profile to a manifest request (JSON.stringify input), so the manifest offers it. */
export function netflixWantVtt(value) {
  const profiles = value?.params?.profiles || value?.profiles;
  if (Array.isArray(profiles) && profiles.some((p) => /^(playready|heaac|webvtt|imsc|dfxp|simplesdh)/.test(String(p))) && !profiles.includes('webvtt-lssdh-ios8')) {
    profiles.push('webvtt-lssdh-ios8');
    return true;
  }
  return false;
}

/** Prime Video GetVodPlaybackResources / GetPlaybackResources JSON. */
export function primeTracks(data) {
  const subs = data?.timedTextUrls?.result || (data?.subtitleUrls ? data : null);
  if (!subs) return null;
  const list = [...(subs.subtitleUrls || []), ...(subs.forcedNarrativeUrls || [])];
  if (!list.length) return null;
  const vid = data?.playbackData?.result?.contentId || data?.catalogMetadata?.catalog?.id || null;
  // What plays before the programme (recap, intro ads) sits in the same video: subtitle times start after it.
  let lead = 0;
  for (const part of data?.vodPlaylistedPlaybackUrls?.result?.playbackUrls?.intraTitlePlaylist || []) {
    if (part?.type === 'Main') break;
    lead += (Number(part?.endMs) || 0) - (Number(part?.startMs) || 0);
  }
  return {
    vid,
    lead,
    tracks: list
      .filter((t) => t?.url)
      .map((t) => ({
        lang: t.languageCode || '',
        label: t.displayName || t.languageCode || '',
        sdh: /sdh|caption/i.test(t.type || '') || /\[cc\]|sdh/i.test(t.displayName || ''),
        forced: /forced/i.test(t.type || '') || /forced/i.test(t.displayName || ''),
        url: t.url,
        format: /vtt/i.test(t.format || '') ? 'vtt' : 'ttml',
      })),
  };
}

/** bilibili player/v2 (or wbi/v2) JSON: data.subtitle.subtitles. */
export function bilibiliTracks(data) {
  const list = data?.data?.subtitle?.subtitles;
  if (!Array.isArray(list)) return null;
  return {
    vid: data.data.bvid || null,
    tracks: list
      .filter((t) => t?.subtitle_url)
      .map((t) => ({
        lang: String(t.lan || '').replace(/^ai-/, ''),
        label: t.lan_doc || t.lan || '',
        sdh: false,
        forced: false,
        auto: Boolean(t.ai_type) || /^ai-/.test(t.lan || ''),
        url: absUrl(t.subtitle_url, 'https://www.bilibili.com/'),
        format: 'bilibili',
      })),
  };
}

/** Udemy lecture JSON (api-2.0 ... fields[asset]=captions): captions written by people before auto ones. */
export function udemyTracks(data) {
  const list = data?.asset?.captions || data?.captions;
  if (!Array.isArray(list)) return null;
  return {
    vid: data?.id != null ? String(data.id) : null,
    tracks: list
      .filter((t) => t?.url)
      .map((t) => ({
        lang: String(t.locale_id || t.language || '').replace('_', '-'),
        label: t.video_label || t.title || t.locale_id || '',
        sdh: false,
        forced: false,
        auto: t.source === 'auto',
        url: t.url,
        format: 'vtt',
      }))
      .sort((a, b) => a.auto - b.auto),
  };
}

/** Vimeo player config: request.text_tracks (URLs relative to the config's host). */
export function vimeoTracks(data, configUrl) {
  const list = data?.request?.text_tracks;
  if (!Array.isArray(list)) return null;
  return {
    vid: data?.video?.id != null ? String(data.video.id) : null,
    tracks: list
      .filter((t) => t?.url)
      .map((t) => ({
        lang: t.lang || '',
        label: t.label || t.lang || '',
        sdh: t.kind === 'captions',
        forced: false,
        auto: /auto/i.test(t.label || '') || t.provenance === 'ai_generated',
        url: absUrl(t.url, configUrl),
        format: 'vtt',
      }))
      .sort((a, b) => a.auto - b.auto),
  };
}

/**
 * ZDF player PTMD JSON (api.zdf.de/tmd/…/ptmd/…): `captions` lists each language and kind once per format
 * (WebVTT and EBU-TT-D). Keeps the WebVTT file, or the EBU-TT one (TTML) when that is all there is.
 * Classes: "hoh" captions for the hard of hearing, "omu" subtitles of a programme in its original language.
 */
export function zdfTracks(data) {
  const list = data?.captions;
  if (!Array.isArray(list)) return null;
  const KIND = { hoh: 'CC', omu: 'OmU' };
  const byKind = new Map();
  for (const c of list) {
    if (!c?.uri) continue;
    const vtt = /vtt/i.test(c.format || '') || /\.vtt(\?|$)/i.test(c.uri);
    const kind = `${c.language || ''}|${c.class || ''}`;
    const old = byKind.get(kind);
    if (!old || (vtt && old.format !== 'vtt')) {
      byKind.set(kind, {
        lang: c.language || '',
        label: [c.language || '', KIND[c.class] || c.class].filter(Boolean).join(' · '),
        sdh: c.class === 'hoh',
        forced: /forced/i.test(c.class || ''),
        auto: false,
        url: c.uri,
        format: vtt ? 'vtt' : 'ttml',
      });
    }
  }
  return { vid: data.basename || null, tracks: [...byKind.values()] };
}

/** edX video block metadata (the data-metadata attribute): one transcript URL per language. */
export function edxTracks(meta, base) {
  const url = meta?.transcriptTranslationUrl;
  const langs = meta?.transcriptLanguages;
  if (!url || !langs) return null;
  return {
    vid: meta.saveStateUrl || null,
    tracks: Object.entries(langs).map(([lang, label]) => ({
      lang,
      label: String(label),
      sdh: false,
      forced: false,
      url: absUrl(url.replace('__lang__', lang), base),
      format: 'json',
    })),
  };
}

// ---- HLS (Disney+) ----

const hlsAttrs = (line) => {
  const out = {};
  for (const m of line.matchAll(/([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g)) out[m[1]] = m[3] ?? m[2];
  return out;
};

/** Subtitle renditions of an HLS master playlist (#EXT-X-MEDIA:TYPE=SUBTITLES). */
export function hlsSubtitleTracks(master, masterUrl) {
  const tracks = [];
  const seen = new Set();
  for (const line of String(master || '').split(/\r?\n/)) {
    if (!line.startsWith('#EXT-X-MEDIA:') || !/TYPE=SUBTITLES/.test(line)) continue;
    const a = hlsAttrs(line.slice(13));
    if (!a.URI) continue;
    const url = absUrl(a.URI, masterUrl);
    if (seen.has(url)) continue;
    seen.add(url);
    tracks.push({
      lang: a.LANGUAGE || '',
      label: a.NAME || a.LANGUAGE || '',
      sdh: /describes-music-and-sound|transcribes-spoken-dialog/.test(a.CHARACTERISTICS || '') || /\bCC\b|SDH/i.test(a.NAME || ''),
      forced: a.FORCED === 'YES',
      playlist: url,
      format: 'vtt',
    });
  }
  return tracks;
}

/**
 * Segment URLs of an HLS media playlist. Ads and bumpers are cut off by #EXT-X-DISCONTINUITY: the longest run of
 * segments is the programme.
 */
export function hlsSegmentUrls(playlist, playlistUrl) {
  const groups = [[]];
  for (const raw of String(playlist || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-DISCONTINUITY')) groups.push([]);
    else if (!line.startsWith('#')) groups[groups.length - 1].push(absUrl(line, playlistUrl));
  }
  return groups.reduce((a, b) => (b.length > a.length ? b : a));
}

/** One WebVTT text from several segment files (their headers dropped, cues kept in order). */
export function joinVtt(files) {
  const body = files.map((f) =>
    String(f || '')
      .replace(/^﻿/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/^WEBVTT[^\n]*\n(?:[^\n]+\n)*/, ''),
  );
  return `WEBVTT\n\n${body.join('\n\n')}`;
}

// ---- DASH (Max) ----

/** A minimal XML tree: { name, attrs, children } (enough for an MPD; no namespaces kept). */
function xmlTree(xml) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of String(xml || '').replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, '').matchAll(re)) {
    if (m[5] !== undefined) {
      stack[stack.length - 1].text += m[5].trim();
      continue;
    }
    const name = m[2].replace(/^[\w-]+:/, '');
    if (m[1]) {
      while (stack.length > 1 && stack.pop().name !== name);
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].replace(/^[\w-]+:/, '')] = a[2] ?? a[3];
    const node = { name, attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}
const kids = (n, name) => (n?.children || []).filter((c) => c.name === name);
const kid = (n, name) => kids(n, name)[0];

/** "PT1H2M3.5S" → ms. */
export function isoDurationMs(v) {
  const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(v || '').trim());
  if (!m) return 0;
  const [, d = 0, h = 0, min = 0, s = 0] = m;
  return Math.round((((+d * 24 + +h) * 60 + +min) * 60 + +s) * 1000);
}

const fillTemplate = (tpl, vars) =>
  tpl.replace(/\$(RepresentationID|Number|Time|Bandwidth)(?:%0(\d+)d)?\$/g, (_, k, w) => (w ? String(vars[k]).padStart(+w, '0') : String(vars[k])));

/**
 * Text tracks of a DASH manifest. Each period of the programme is one part: a single file (BaseURL) or numbered
 * segments (SegmentTemplate with SegmentTimeline or a fixed duration).
 */
export function dashTextTracks(mpdXml, mpdUrl) {
  const mpd = kid(xmlTree(mpdXml), 'MPD');
  if (!mpd) return [];
  const mpdBase = absUrl(kid(mpd, 'BaseURL')?.text || '', mpdUrl) || mpdUrl;
  const total = isoDurationMs(mpd.attrs.mediaPresentationDuration);
  const periods = kids(mpd, 'Period');
  const byKey = new Map();
  periods.forEach((period, pi) => {
    const start = isoDurationMs(period.attrs.start);
    const next = periods[pi + 1] ? isoDurationMs(periods[pi + 1].attrs.start) : total;
    const duration = isoDurationMs(period.attrs.duration) || Math.max(0, next - start);
    const periodBase = absUrl(kid(period, 'BaseURL')?.text || '', mpdBase) || mpdBase;
    for (const set of kids(period, 'AdaptationSet')) {
      const rep = kid(set, 'Representation');
      const mime = set.attrs.mimeType || rep?.attrs.mimeType || '';
      const isText = set.attrs.contentType === 'text' || /^text\/|^application\/ttml/.test(mime);
      if (!isText || !rep) continue;
      const roles = kids(set, 'Role').map((r) => r.attrs.value || '');
      const lang = set.attrs.lang || rep.attrs.lang || '';
      const forced = roles.some((r) => /forced/.test(r)) || /forced/i.test(set.attrs.label || '');
      const sdh = roles.includes('caption') || kids(set, 'Accessibility').length > 0;
      const setBase = absUrl(kid(set, 'BaseURL')?.text || '', periodBase) || periodBase;
      const repBase = absUrl(kid(rep, 'BaseURL')?.text || '', setBase) || setBase;
      const tpl = kid(rep, 'SegmentTemplate') || kid(set, 'SegmentTemplate');
      let urls = [];
      if (tpl?.attrs.media) {
        const timescale = Number(tpl.attrs.timescale) || 1;
        const startNumber = Number(tpl.attrs.startNumber ?? 1);
        const vars = { RepresentationID: rep.attrs.id || '', Bandwidth: rep.attrs.bandwidth || '' };
        const timeline = kid(tpl, 'SegmentTimeline');
        if (timeline) {
          let number = startNumber;
          let time = 0;
          for (const s of kids(timeline, 'S')) {
            if (s.attrs.t != null) time = Number(s.attrs.t);
            const d = Number(s.attrs.d) || 0;
            for (let r = 0; r <= (Number(s.attrs.r) || 0); r++) {
              urls.push(absUrl(fillTemplate(tpl.attrs.media, { ...vars, Number: number++, Time: time }), repBase));
              time += d;
            }
          }
        } else if (tpl.attrs.duration) {
          const count = Math.ceil(duration / ((Number(tpl.attrs.duration) / timescale) * 1000)) || 1;
          for (let i = 0; i < count; i++) {
            urls.push(absUrl(fillTemplate(tpl.attrs.media, { ...vars, Number: startNumber + i, Time: (i * Number(tpl.attrs.duration)) | 0 }), repBase));
          }
        }
      } else if (kid(rep, 'BaseURL')) {
        urls = [repBase];
      }
      if (!urls.length) continue;
      const key = `${lang}|${forced}|${sdh}|${set.attrs.label || ''}`;
      if (!byKey.has(key)) {
        byKey.set(key, { lang, label: set.attrs.label || lang, sdh, forced, parts: [], format: /ttml|xml/.test(mime) ? 'ttml' : 'vtt' });
      }
      byKey.get(key).parts.push({ urls, offset: start });
    }
  });
  return [...byKey.values()];
}

const vttMs = (h, m, s, f) => ((+(h || 0) * 60 + +m) * 60 + +s) * 1000 + +String(f).padEnd(3, '0');
const vttStamp = (ms) => {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
};
const VTT_TIME = /(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{1,3})/g;

/**
 * WebVTT of one period moved to the programme's clock. Periods whose cue times already count from the programme
 * start are left alone.
 */
export function shiftVtt(text, offset) {
  const first = /(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{1,3})\s*-->/.exec(text);
  if (!offset || !first || vttMs(first[1], first[2], first[3], first[4]) >= offset - 1000) return text;
  return text.replace(/^.*-->.*$/gm, (line) => line.replace(VTT_TIME, (_, h, m, s, f) => vttStamp(vttMs(h, m, s, f) + offset)));
}
