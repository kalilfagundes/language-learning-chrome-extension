// Streaming and course sites (src/sites.js): the same overlay as on Stremio, with the site's own subtitle tracks
// as learning subtitles. sites-main.js runs in the page's world, sees what the player downloads and fetches the
// files; this script asks it over postMessage.

const sitePending = new Map();
let siteSeq = 0;
window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.sll !== 'site-res') return;
  const p = sitePending.get(e.data.id);
  if (!p) return;
  sitePending.delete(e.data.id);
  if (e.data.ok) p.resolve(e.data.data);
  else p.reject(new Error(e.data.error || 'the page did not answer'));
});
function siteMain(op, args = {}, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const id = ++siteSeq;
    sitePending.set(id, { resolve, reject });
    window.postMessage({ sll: 'site-req', id, op, ...args }, location.origin);
    setTimeout(() => sitePending.delete(id) && reject(new Error('The page did not answer (reload the tab)')), timeoutMs);
  });
}

// The site's own subtitles would sit under the learning ones: hide them while ours are showing.
const SITE_CAPTIONS = {
  netflix: '.player-timedtext',
  disney: '.hive-subtitle-renderer-wrapper, .TimedTextOverlay',
  prime: '.atvwebplayersdk-captions-overlay, .atvwebplayersdk-captions-text',
  max: '[class*=CaptionWindow-Fuse-Web-Play]',
  coursera: '.rc-VideoCaption, [class*="caption-container"]',
  udemy: '[class*=captions-display], [class*=_caption-container_], [class*=_cue-text_]',
  ted: '#subtitles-container, [class*="subtitles-container"]',
  vimeo: '.vp-captions',
  edx: '.video-wrapper .closed-captions',
  deeplearning: '.vds-captions',
  bilibili: '.bpx-player-subtitle-wrap',
  zdf: '.zdfplayer-subtitles-unscoped',
};
{
  const site = siteFor(location.hostname)?.id;
  const style = document.createElement('style');
  const showing = 'html.sll-site-learning body:has(.sll-root .sll-subs:not([style*="none"]))';
  // Players that draw the browser's own cues (Vimeo, Coursera, plain <track>) are covered by video::cue.
  style.textContent = site
    ? `${showing} :is(${SITE_CAPTIONS[site]}) { display: none !important; }
       ${showing} video::cue { color: transparent !important; background: transparent !important; }`
    : '';
  document.documentElement.append(style);
}

/** The programme's <video>: the biggest one on the page (Disney+ keeps it in its player's shadow root). */
function siteMainVideo() {
  const all = [...document.querySelectorAll('video')];
  const shadow = document.querySelector('disney-web-player')?.shadowRoot?.querySelector('video');
  if (shadow) all.push(shadow);
  const id = siteFor(location.hostname)?.id;
  if (id === 'ted') return document.querySelector('media-controller video[slot="media"], video[slot="media"]') || null;
  // Prime Video: the programme's player is #dv-web-player while it is full screen; the trailer
  // player next to it has the same size.
  if (id === 'prime') {
    const main = document.querySelector('#dv-web-player.dv-player-fullscreen .atvwebplayersdk-video-surface video[src]');
    if (main) return (siteLastVideo = main);
  }
  // Keep the video in use while it lives, so pausing never hands the overlay to a trailer of the same size.
  const playing = (v) => !v.paused && !v.ended && v.readyState > 2;
  const last = siteLastVideo;
  if (last?.isConnected && last.readyState > 0 && (playing(last) || !all.some((v) => v !== last && playing(v)))) return last;
  siteLastVideo = pickProgrammeVideo(all);
  return siteLastVideo;
}
let siteLastVideo = null;

/**
 * Pages can hold several big videos (Prime Video keeps a trailer player and moves the programme between its two
 * players): the one playing wins, then one that has loaded something, then the biggest.
 */
function pickProgrammeVideo(all) {
  const rank = (v) => (!v.paused && !v.ended && v.readyState > 2 ? 2 : v.readyState > 0 ? 1 : 0);
  return (
    all
      .filter((v) => v.getBoundingClientRect().width > 200)
      .sort((a, b) => rank(b) - rank(a) || b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] || null
  );
}

/**
 * Video time minus subtitle time, measured from lines the site's own player shows (a bound timeline).
 * Prime Video stitches ads into the programme's video, so after an ad break the subtitle files no longer match the
 * video's clock; the player's own captions always do. Each new caption that matches exactly one line gives a sample;
 * the median of the last ones is applied, and a jump (an ad) is believed once two samples agree on it.
 */
function boundTimeline() {
  const LIMIT = 18e5;
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  let samples = [];
  let applied = 0;
  let pendingJump;
  return {
    get value() {
      return applied;
    },
    reset() {
      samples = [];
      applied = 0;
      pendingJump = undefined;
    },
    /** `videoMs` when the caption of a line starting at `lineMs` appeared; true when the offset changed. */
    sample(videoMs, lineMs) {
      const n = videoMs - lineMs;
      if (!Number.isFinite(n) || Math.abs(n) > LIMIT) return false;
      const ref = samples.length >= 3 ? applied : samples.length ? median(samples) : undefined;
      if (ref !== undefined && Math.abs(n - ref) > 1500) {
        if (pendingJump === undefined || Math.abs(n - pendingJump) > 500) {
          pendingJump = n;
          return false;
        }
        samples = [pendingJump, n];
        pendingJump = undefined;
        const next = Math.round((samples[0] + n) / 2);
        const changed = Math.abs(next - applied) >= 20;
        applied = next;
        return changed;
      }
      pendingJump = undefined;
      samples.push(n);
      if (samples.length > 9) samples.shift();
      if (samples.length < 3) return false;
      const next = Math.round(median(samples));
      if (Math.abs(next - applied) < 20) return false;
      applied = next;
      return true;
    },
  };
}

const squashText = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[\p{P}\p{S}\s]+/gu, '');

/** Lines of a Prime Video TTML file, enough to recognise the player's captions: [{ start, text }] in ms. */
function ttmlLines(raw) {
  const ms = (t) => {
    const m = String(t).match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
    return m ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 : NaN;
  };
  const lines = [];
  for (const m of String(raw).matchAll(/<p\b[^>]*\bbegin="([^"]+)"[^>]*>([\s\S]*?)<\/p>/g)) {
    lines.push({ start: ms(m[1]), text: m[2].replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '') });
  }
  return lines;
}

/**
 * Prime Video: keeps the subtitles on the video's clock by following the captions its player draws (hidden under
 * ours). The player shows the language chosen in its menu; when that is not the learning language,
 * that track is read too so its lines can be recognised.
 */
function primeCalibration() {
  const clock = boundTimeline();
  const CAPTION = '.dv-player-fullscreen .atvwebplayersdk-captions-text';
  let learning = []; // the learning subtitles' lines, lead already added
  let other = { key: '', lines: null };
  let key = '';
  let lastText = '';
  let prev = null; // { raw, wall } at the previous caption change
  const playerLanguage = () => {
    try {
      return JSON.parse(localStorage.getItem('atvwebplayersdk_html5_previous_captions') || 'null')?.language || '';
    } catch {
      return '';
    }
  };
  const base = (lang) => String(lang).toLowerCase().split(/[-_]/)[0];
  const unique = (lines, squashed) => {
    let hit = null;
    for (const l of lines) {
      if (squashText(l.text) !== squashed) continue;
      if (hit) return null;
      hit = l;
    }
    return hit;
  };
  async function loadOther(vid, lang, lead) {
    const k = `${vid}|${lang}`;
    if (other.key === k) return;
    other = { key: k, lines: null };
    try {
      const { tracks } = await siteMain('tracks', { vid });
      const t = tracks.find((x) => base(x.lang) === base(lang) && !x.forced) || tracks.find((x) => base(x.lang) === base(lang));
      if (!t) return;
      const { raw, lead: l } = await siteMain('caption', { vid, key: t.key }, 60000);
      if (other.key === k) other.lines = ttmlLines(raw).map((x) => ({ ...x, start: x.start + (l ?? lead ?? 0) }));
    } catch {}
  }
  let switchedOn = '';
  setInterval(() => {
    const sv = siteVideo(location);
    if (sv?.site !== 'prime' || !learning.length) return;
    if (sv.id !== key) {
      key = sv.id;
      clock.reset();
      prev = null;
    }
    // The player draws captions only while they are on: switch them on once per episode (they stay hidden under
    // ours). Its buttons exist only while its controls show, so this happens the first time the mouse moves over it.
    if (!playerLanguage() && switchedOn !== key) {
      const toggle = document.querySelector('#atvwebplayersdk-captions-toggle-button');
      if (toggle) {
        switchedOn = key;
        toggle.click();
      }
    }
    const text = [...document.querySelectorAll(CAPTION)].map((e) => e.textContent).join(' ').replace(/\s+/g, ' ').trim();
    if (text === lastText) return;
    const before = lastText;
    lastText = text;
    const v = siteMainVideo();
    if (!v) return;
    const raw = v.currentTime * 1000;
    const last = prev;
    prev = { raw, wall: performance.now() };
    // Checks: playing smoothly since the previous change (no seek or stall in between), a new line.
    if (!text || !last || v.paused || v.seeking) return;
    if (Math.abs(raw - last.raw - (performance.now() - last.wall) * (v.playbackRate || 1)) > 250) return;
    const squashed = squashText(text);
    const was = squashText(before);
    if (squashed.length < 2 || (was && (squashed.includes(was) || was.includes(squashed)))) return;
    const lang = playerLanguage();
    if (lang) loadOther(sv.id, lang, 0);
    const hit = unique(learning, squashed) || (other.lines ? unique(other.lines, squashed) : null);
    if (hit) clock.sample(raw, hit.start);
  }, 60);
  return {
    offset: () => clock.value,
    setLines(cues) {
      learning = cues;
    },
  };
}

const SITE_TITLE_SUFFIX = /\s*[|·•–—_-]\s*(?:哔哩哔哩\s*[_-]\s*)?(Netflix|Disney\+|Prime Video|Amazon\.\w+.*|Max|HBO Max|Coursera|Udemy|TED Talk|TED|Vimeo|edX|DeepLearning\.AI|bilibili|ZDF|ZDFmediathek|哔哩哔哩.*)\s*$/i;

/**
 * The overlay's env on a streaming or course site: `base` (the extension bridge, or the dev server in
 * public/dev-sites.js) plus the site parts. `transcriptFrom(src, mode, raw, format)` builds the transcript.
 */
function sitesEnv(base, transcriptFrom) {
  const tracks = new Map(); // source id → { vid, key }
  const site = () => siteVideo(location);
  const prime = siteFor(location.hostname)?.id === 'prime' ? primeCalibration() : null;
  return {
    ...base,
    timeOffset: prime ? () => prime.offset() : undefined,
    locate() {
      // ZDF: the video is the one whose file plays (sites-main.js names it): a new episode does not always change
      // the URL, and the URL's last part is not unique enough to key saved subtitles by.
      if (siteFor(location.hostname)?.id === 'zdf') {
        const playing = document.documentElement.dataset.sllZdf;
        return playing ? { info: { type: 'zdf', id: playing, videoId: playing }, video: siteMainVideo() } : null;
      }
      const sv = site();
      return sv ? { info: { type: sv.site, id: sv.id, videoId: sv.id }, video: siteMainVideo() } : null;
    },
    // Ads that play in another <video> (TED) or over the programme (Prime Video).
    suspended() {
      const id = site()?.site;
      if (id === 'ted') return [...document.querySelectorAll('video:not([slot="media"])')].some((v) => !v.paused && !v.ended && v.getBoundingClientRect().width > 100);
      if (id === 'prime') return Boolean(document.querySelector('.atvwebplayersdk-ad-timer-text, [class*="adtimeindicator"]'));
      if (id === 'netflix') return Boolean(document.querySelector('[data-uia="ads-info-container"], [data-uia="ad-break-timer"]'));
      return false;
    },
    // Netflix stops with an error ("M7375") when a script sets currentTime: seek through its player.
    seek(video, seconds) {
      if (site()?.site !== 'netflix') {
        video.currentTime = seconds;
        return;
      }
      siteMain('seek', { seconds }, 5000).catch(() => {});
    },
    resumeUrl(at) {
      const sv = site();
      if (!sv) return location.href;
      const u = new URL(location.href);
      if (sv.site === 'netflix') return `https://www.netflix.com/watch/${sv.id}?t=${at}`;
      if (sv.site === 'vimeo') return `${u.origin}${u.pathname}#t=${at}s`;
      if (sv.site === 'bilibili' || sv.site === 'ted' || sv.site === 'udemy') {
        u.searchParams.set(sv.site === 'udemy' ? 'start' : 't', String(at));
        return u.href;
      }
      return location.href;
    },
    async mediaTitle() {
      const netflix = document.querySelector('[data-uia="video-title"]');
      if (netflix?.textContent.trim()) return [...netflix.children].map((c) => c.textContent.trim()).filter(Boolean).join(' · ') || netflix.textContent.trim();
      // ZDF: the tab title is just "ZDF" on /play pages; the page heading names the show and the episode.
      const zdf = siteFor(location.hostname)?.id === 'zdf' && document.querySelector('main h1, h1')?.textContent.trim();
      if (zdf) return zdf;
      const og = document.querySelector('meta[property="og:title"]')?.content;
      return (og || document.title).replace(SITE_TITLE_SUFFIX, '').trim() || document.title;
    },
    async sources(type, vid) {
      const [{ tracks: list }, s] = await Promise.all([siteMain('tracks', { vid }), base.settings()]);
      const mine = learningTracks(list, s.learnIso);
      document.documentElement.classList.toggle('sll-site-learning', mine.length > 0);
      return mine.map((t) => {
        const url = siteSourceId(type, vid, encodeURIComponent(t.key));
        tracks.set(url, { vid, key: t.key });
        const tags = [t.sdh && 'CC', t.forced && 'forced only', t.auto && 'auto-generated'].filter(Boolean);
        return { url, lang: t.lang, label: [t.label || t.lang, ...tags].join(' · ') };
      });
    },
    async transcript(src, mode) {
      const t = tracks.get(src);
      if (!t) return base.transcript(src, mode); // saved earlier: the background still has its copy
      const { raw, format, lead } = await siteMain('caption', t, 60000);
      if (!String(raw || '').trim()) throw new Error('The site sent empty subtitles; play the video for a moment and try again');
      const cues = await transcriptFrom(src, mode, raw, format);
      // Prime Video plays a recap or intro before the programme in the same video.
      const timed = lead ? cues.map((c) => ({ ...c, start: c.start + lead, end: c.end + lead })) : cues;
      prime?.setLines(timed);
      return timed;
    },
  };
}
