// YouTube captions: which tracks count as the language being learned, the caption-file URL for a track,
// and YouTube's json3 caption format as cues. No imports: build.js also concatenates this into the
// YouTube content script.

/** The video id of a YouTube page (watch and live pages; Shorts are left alone), or null. */
export function youtubeVideoId(loc) {
  const path = loc.pathname || '';
  if (path === '/watch') return new URLSearchParams(loc.search || '').get('v') || null;
  const m = /^\/live\/([\w-]{11})/.exec(path);
  return m ? m[1] : null;
}

/** "de-DE" → "de"; YouTube and the translators both use "iw" for Hebrew, some lists use "he". */
function baseLang(code) {
  const b = String(code || '').toLowerCase().split('-')[0];
  return b === 'he' ? 'iw' : b;
}

/** A learning-subtitle source id for one YouTube caption track (optionally machine-translated by YouTube). */
export function youtubeSourceId({ videoId, lang, kind = '', tlang = '' }) {
  return `yt:${videoId}:${lang}:${kind}:${tlang}`;
}

export function parseYouTubeSourceId(src) {
  const m = /^yt:([\w-]+):([^:]+):([^:]*):([^:]*)$/.exec(String(src || ''));
  return m ? { videoId: m[1], lang: m[2], kind: m[3], tlang: m[4] } : null;
}

/**
 * Learning-subtitle sources for a video: its caption tracks in the language being learned (written ones first,
 * then auto-generated). When there is none, YouTube's own machine translation of another track is offered.
 * @param {{tracks: {lang, kind, name, translatable}[], translationLanguages?: {lang, name}[]}} meta
 */
export function youtubeSources(videoId, meta, learnIso, learnName = learnIso) {
  const want = baseLang(learnIso);
  const tracks = meta?.tracks || [];
  const own = tracks
    .filter((t) => baseLang(t.lang) === want)
    .sort((a, b) => (a.kind === 'asr') - (b.kind === 'asr'));
  if (own.length) {
    return own.map((t) => ({
      url: youtubeSourceId({ videoId, lang: t.lang, kind: t.kind }),
      lang: t.lang,
      label: t.name || t.lang,
    }));
  }
  const target = (meta?.translationLanguages || []).find((l) => baseLang(l.lang) === want);
  const from =
    tracks.find((t) => t.translatable && t.kind !== 'asr' && baseLang(t.lang) === 'en') ||
    tracks.find((t) => t.translatable && t.kind !== 'asr') ||
    tracks.find((t) => t.translatable);
  if (!target || !from) return [];
  return [
    {
      url: youtubeSourceId({ videoId, lang: from.lang, kind: from.kind, tlang: target.lang }),
      lang: target.lang,
      label: `${learnName} · YouTube translation of ${from.name || from.lang}`,
    },
  ];
}

/**
 * The caption-file URL for a track, built from a caption request the YouTube player made itself
 * (it carries the proof-of-origin token YouTube now requires; the token is not tied to one language).
 */
export function youtubeCaptionUrl(playerUrl, { lang, kind = '', tlang = '' }) {
  const u = new URL(playerUrl, 'https://www.youtube.com');
  u.searchParams.set('lang', lang);
  if (kind) u.searchParams.set('kind', kind);
  else u.searchParams.delete('kind');
  if (tlang) u.searchParams.set('tlang', tlang);
  else u.searchParams.delete('tlang');
  u.searchParams.set('fmt', 'json3');
  return u.href;
}

/**
 * YouTube's json3 captions as cues { start, end, text } in ms. Auto-generated tracks arrive as overlapping
 * "rolling" lines plus newline-only append events: those are dropped and each line ends when the next begins.
 */
export function parseYouTubeTimedText(json) {
  const data = typeof json === 'string' ? JSON.parse(json || '{}') : json;
  const cues = [];
  for (const e of data?.events || []) {
    if (!e.segs || e.aAppend) continue;
    const text = e.segs
      .map((s) => s.utf8 || '')
      .join('')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .trim();
    if (!text) continue;
    const start = Number(e.tStartMs) || 0;
    cues.push({ start, end: start + (Number(e.dDurationMs) || 0), text });
  }
  cues.sort((a, b) => a.start - b.start);
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1];
    if (next && next.start > cues[i].start && cues[i].end > next.start) cues[i].end = next.start;
    if (cues[i].end <= cues[i].start) cues[i].end = cues[i].start + 1000;
  }
  return cues;
}
