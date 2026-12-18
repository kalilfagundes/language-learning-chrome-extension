// Video sites besides Stremio and YouTube: which site a page belongs to, a stable id for the video it plays,
// and which subtitle tracks count as the language being learned. No imports: build.js also concatenates this
// into the sites content script.

/** Each site: hosts it runs on and how its URL names the video (null → not a video page). */
export const SITES = [
  { id: 'netflix', name: 'Netflix', hosts: /(^|\.)netflix\.com$/, video: (p) => /^\/watch\/(\d+)/.exec(p)?.[1] },
  { id: 'disney', name: 'Disney+', hosts: /(^|\.)disneyplus\.com$/, video: (p) => /\/(?:video|play)\/([\w-]+)/.exec(p)?.[1] },
  { id: 'prime', name: 'Prime Video', hosts: /(^|\.)primevideo\.com$/, video: (p, q) => /\/detail\/([\w.-]+)/.exec(p)?.[1] || q.get('gti') },
  { id: 'max', name: 'Max', hosts: /(^|\.)(hbo)?max\.com$/, video: (p) => /\/video\/watch\/([\w-]+(?:\/[\w-]+)?)/.exec(p)?.[1] },
  { id: 'coursera', name: 'Coursera', hosts: /(^|\.)coursera\.org$/, video: (p) => /^\/learn\/([^/]+)\/lecture\/([^/]+)/.exec(p)?.slice(1).join('/') },
  { id: 'udemy', name: 'Udemy', hosts: /(^|\.)udemy\.(com|cn)$/, video: (p) => /\/course\/([^/]+)\/learn\/lecture\/(\d+)/.exec(p)?.slice(1).join('/') },
  { id: 'ted', name: 'TED', hosts: /(^|\.)ted\.com$/, video: (p) => /^\/talks\/([^/?#]+)/.exec(p)?.[1] },
  { id: 'vimeo', name: 'Vimeo', hosts: /(^|\.)vimeo\.com$/, video: (p) => /^\/(?:video\/)?(\d{5,})/.exec(p)?.[1] },
  { id: 'edx', name: 'edX', hosts: /(^|\.)edx\.org$/, video: (p) => (/\/courses?\/|\/learning\/course\/|^\/xblock\//.test(p) ? p.replace(/\/+$/, '') : null) },
  { id: 'deeplearning', name: 'DeepLearning.AI', hosts: /(^|\.)deeplearning\.ai$/, video: (p) => (/\/lesson\//.test(p) ? p.replace(/\/+$/, '') : null) },
  // ZDF: /play/<section>/<show>/<episode> (older links say /video/… and are moved to /play/…).
  { id: 'zdf', name: 'ZDF', hosts: /(^|\.)zdf\.de$/, video: (p) => /^\/(?:play|video)\/[^/]+\/[^/]+\/([^/?#]+?)\/?$/.exec(p)?.[1] },
  {
    id: 'bilibili',
    name: 'bilibili',
    hosts: /(^|\.)bilibili\.com$/,
    video: (p, q) => {
      // bilibili moves foreign visitors to a localised path (/pt/video/…).
      const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?video\/(BV\w+|av\d+)/i.exec(p) || /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?bangumi\/play\/(ep\d+|ss\d+)/i.exec(p);
      return m ? `${m[1]}${q.get('p') ? `:${q.get('p')}` : ''}` : null;
    },
  },
];

export function siteFor(hostname) {
  return SITES.find((s) => s.hosts.test(String(hostname || '').toLowerCase())) || null;
}

/** { site, id } for the video a page plays, or null. */
export function siteVideo(loc) {
  const site = siteFor(loc.hostname);
  if (!site) return null;
  const id = site.video(loc.pathname || '/', new URLSearchParams(loc.search || ''));
  return id ? { site: site.id, name: site.name, id } : null;
}

/** "de-DE", "deu", "ger", "German", "Deutsch" → "de" (the forms streaming sites use for track languages). */
const NAME_TO_ISO = {
  english: 'en', german: 'de', deutsch: 'de', french: 'fr', français: 'fr', francais: 'fr', spanish: 'es', español: 'es',
  espanol: 'es', italian: 'it', italiano: 'it', portuguese: 'pt', português: 'pt', portugues: 'pt', dutch: 'nl', nederlands: 'nl',
  russian: 'ru', japanese: 'ja', korean: 'ko', chinese: 'zh', polish: 'pl', turkish: 'tr', arabic: 'ar', hebrew: 'iw',
  hindi: 'hi', swedish: 'sv', norwegian: 'no', danish: 'da', finnish: 'fi', greek: 'el', czech: 'cs', hungarian: 'hu',
  romanian: 'ro', ukrainian: 'uk', vietnamese: 'vi', thai: 'th', indonesian: 'id',
};
const ISO3_TO_ISO = {
  eng: 'en', deu: 'de', ger: 'de', fra: 'fr', fre: 'fr', spa: 'es', ita: 'it', por: 'pt', pob: 'pt', nld: 'nl', dut: 'nl',
  rus: 'ru', jpn: 'ja', kor: 'ko', zho: 'zh', chi: 'zh', pol: 'pl', tur: 'tr', ara: 'ar', heb: 'iw', hin: 'hi', swe: 'sv',
  nor: 'no', nob: 'no', dan: 'da', fin: 'fi', ell: 'el', gre: 'el', ces: 'cs', cze: 'cs', hun: 'hu', ron: 'ro', rum: 'ro',
  ukr: 'uk', vie: 'vi', tha: 'th', ind: 'id', cmn: 'zh', yue: 'zh',
};
export function baseLanguage(code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c) return '';
  if (NAME_TO_ISO[c.split(/[\s(]/)[0]]) return NAME_TO_ISO[c.split(/[\s(]/)[0]];
  const first = c.split(/[-_]/)[0];
  if (ISO3_TO_ISO[first]) return ISO3_TO_ISO[first];
  if (first === 'he') return 'iw';
  if (first === 'nb' || first === 'nn') return 'no';
  return first;
}

/** Tracks in the language being learned, full subtitles before closed captions (SDH) and forced-only tracks last. */
export function learningTracks(tracks, learnIso) {
  const want = baseLanguage(learnIso);
  const rank = (t) => (t.forced ? 2 : t.sdh ? 1 : 0);
  return (tracks || []).filter((t) => baseLanguage(t.lang) === want || baseLanguage(t.label) === want).sort((a, b) => rank(a) - rank(b));
}

/** A learning-subtitle source id for a site track: the page downloads the file, so only it can resolve the id. */
export function siteSourceId(site, videoId, n) {
  return `site:${site}:${encodeURIComponent(videoId)}:${n}`;
}
