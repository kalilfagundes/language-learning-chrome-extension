// Runs in the page's own world (manifest "world": "MAIN") on the streaming and course sites of src/sites.js,
// concatenated after src/streams.js by build.js. It watches what the site's player downloads (manifests,
// playlists, caption lists) to learn the subtitle tracks, and downloads a track when asked, with the page's own
// origin and session. Answers the sites content script over window.postMessage:
//   tracks  → { tracks: [{ key, lang, label, sdh, forced, auto }] } of the video playing
//   caption → { raw, format } of one track
//   seek    → Netflix only: its player stops with an error when a script sets currentTime.
(() => {
  if (window.__sllSites) return;
  window.__sllSites = true;
  const host = location.hostname;
  const on = (re) => re.test(host);

  // Track lists seen so far, newest last: { vid, tracks, page }.
  const sets = [];
  function addSet(set) {
    if (!set?.tracks?.length) return;
    const sig = (s) => s.tracks.map((t) => t.url || t.playlist || t.parts?.[0]?.urls?.[0]).join('|');
    const i = sets.findIndex((s) => sig(s) === sig(set));
    if (i >= 0) sets.splice(i, 1);
    sets.push({ ...set, page: location.pathname });
    while (sets.length > 8) sets.shift();
  }

  // ---- what the player downloads ----
  const DISNEY_MASTER = /\/(?:[^/?]*ctr-all|multivariant_)[^/?]*\.m3u8(\?|$)/i;
  const MAX_MPD = /\/dash\.mpd(\?|$)/i;
  const TED_VTT = /hls\.ted\.com\/.+\/subtitles\/[^/]+\/full\.vtt/;
  const ZDF_PTMD = /api\.zdf\.de\/tmd\/\d+\/[^/]+\/vod\/ptmd\//; // needs the player's Api-Auth header: read, never fetched again
  let tedTemplate = '';
  const seen = new Set();

  function onBody(url, body) {
    try {
      const json = () => (typeof body === 'string' ? JSON.parse(body) : body);
      if (on(/primevideo\.com$|amazon\./) && /GetVodPlaybackResources|GetPlaybackResources/.test(url)) addSet(primeTracks(json()));
      else if (on(/bilibili\.com$/) && /api\.bilibili\.com\/x\/player\/(?:wbi\/)?v2\b/.test(url)) addSet(bilibiliTracks(json()));
      else if (on(/udemy\./) && /api-2\.0\//.test(url) && /captions/.test(typeof body === 'string' ? body : JSON.stringify(body))) addSet(udemyTracks(json()));
      else if (on(/vimeo\.com$/) && /\/config\b|\/api\/v3\/videos\//.test(url)) addSet(vimeoTracks(json(), url));
      else if (on(/disneyplus\.com$/) && DISNEY_MASTER.test(url)) addSet({ vid: null, tracks: hlsSubtitleTracks(body, url) });
      else if (on(/max\.com$/) && MAX_MPD.test(url)) addSet({ vid: null, tracks: dashTextTracks(body, url) });
      else if (on(/zdf\.de$/) && ZDF_PTMD.test(url)) addSet(zdfTracks(json()));
    } catch {}
  }
  const wanted = (url) =>
    /GetVodPlaybackResources|GetPlaybackResources|api\.bilibili\.com\/x\/player|api-2\.0\/|vimeo\.com\/(?:(?:video\/)?\d+\/config|api\/v3\/videos\/\d+)/.test(url) ||
    DISNEY_MASTER.test(url) ||
    MAX_MPD.test(url) ||
    ZDF_PTMD.test(url);

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    const u = String(url);
    if (wanted(u)) {
      this.addEventListener('load', () => {
        try {
          const body = this.responseType === 'json' ? this.response : this.responseType === '' || this.responseType === 'text' ? this.responseText : null;
          if (body) onBody(this.responseURL || u, body);
        } catch {}
      });
    }
    return open.call(this, method, url, ...rest);
  };
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    const p = realFetch.call(this, input, init);
    const u = String(input?.url || input);
    if (wanted(u)) p.then((res) => res.clone().text().then((t) => onBody(res.url || u, t))).catch(() => {});
    return p;
  };
  // Requests made another way (or before this script ran): fetch them again.
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (TED_VTT.test(e.name)) tedTemplate = e.name;
        if ((DISNEY_MASTER.test(e.name) || MAX_MPD.test(e.name)) && !seen.has(e.name)) {
          seen.add(e.name);
          realFetch(e.name).then((r) => r.text()).then((t) => onBody(e.name, t)).catch(() => {});
        }
      }
    }).observe({ type: 'resource', buffered: true });
  } catch {}

  // Netflix: ask its manifest for WebVTT subtitles, and read the manifest.
  if (on(/netflix\.com$/)) {
    const parse = JSON.parse;
    JSON.parse = function (...args) {
      const value = parse.apply(this, args);
      try {
        if (value && typeof value === 'object' && (value.result?.timedtexttracks || value.timedtexttracks)) addSet(netflixTracks(value));
      } catch {}
      return value;
    };
    const stringify = JSON.stringify;
    JSON.stringify = function (value, ...rest) {
      try {
        if (value && typeof value === 'object' && (value.params?.profiles || value.profiles)) netflixWantVtt(value);
      } catch {}
      return stringify.call(this, value, ...rest);
    };
  }

  // ---- tracks the page shows in its markup ----
  const mainVideo = () => {
    const all = [...document.querySelectorAll('video')];
    const shadow = document.querySelector('disney-web-player')?.shadowRoot?.querySelector('video');
    if (shadow) all.push(shadow);
    if (on(/ted\.com$/)) return document.querySelector('video[slot="media"]');
    const prime = on(/primevideo\.com$/) && document.querySelector('#dv-web-player.dv-player-fullscreen .atvwebplayersdk-video-surface video[src]');
    if (prime) return prime;
    // Same choice as sites-host.js: playing, then loaded, then biggest.
    const rank = (v) => (!v.paused && !v.ended && v.readyState > 2 ? 2 : v.readyState > 0 ? 1 : 0);
    return all.filter((v) => v.getBoundingClientRect().width > 200).sort((a, b) => rank(b) - rank(a) || b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] || null;
  };

  function domSet() {
    // edX: the video block's metadata names a transcript URL per language.
    if (on(/edx\.org$/)) {
      for (const el of document.querySelectorAll('[data-metadata]')) {
        try {
          const set = edxTracks(JSON.parse(el.getAttribute('data-metadata')), location.href);
          if (set?.tracks.length) return set;
        } catch {}
      }
    }
    const v = mainVideo();
    if (!v) return null;
    // TED: the player names its languages in <track> elements, the files live next to the one it downloaded.
    if (on(/ted\.com$/)) {
      const tpl = tedTemplate || [...performance.getEntriesByType('resource')].map((e) => e.name).find((n) => TED_VTT.test(n));
      const master = [...performance.getEntriesByType('resource')].map((e) => e.name).find((n) => /hls\.ted\.com\/.+\/manifest\.m3u8/.test(n));
      const make = (lang) => (tpl ? tpl.replace(/\/subtitles\/[^/]+\//, `/subtitles/${lang}/`) : master ? master.replace(/manifest\.m3u8/, `subtitles/${lang}/full.vtt`) : '');
      const tracks = [...v.querySelectorAll('track[srclang]')]
        .filter((t) => t.srclang)
        .map((t) => ({ lang: t.srclang, label: t.label || t.srclang, sdh: t.kind === 'captions', forced: false, url: make(t.srclang), format: 'vtt' }))
        .filter((t) => t.url);
      if (tracks.length) return { vid: null, tracks };
    }
    // <track src> files (Coursera, DeepLearning.AI with its .m3u8 names, many players).
    const files = [...v.querySelectorAll('track[src]')]
      .filter((t) => t.src && !t.src.startsWith('data:') && /subtitles|captions|^$/.test(t.kind || ''))
      .map((t) => ({
        lang: t.srclang || '',
        label: t.label || t.srclang || '',
        sdh: t.kind === 'captions',
        forced: /forced/i.test(t.label || ''),
        url: on(/deeplearning\.ai$/) ? t.src.replace(/\.m3u8(\?|$)/, '.vtt$1') : t.src,
        format: 'vtt',
      }));
    if (files.length) return { vid: null, tracks: files };
    // Text tracks the player filled itself (Vimeo, Coursera): read their cues.
    const cues = [...v.textTracks]
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => /subtitles|captions/.test(t.kind) && t.language)
      .map(({ t, i }) => ({ lang: t.language, label: t.label || t.language, sdh: t.kind === 'captions', forced: /forced/i.test(t.label || ''), textTrack: i, format: 'vtt' }));
    return cues.length ? { vid: null, tracks: cues } : null;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const keyOf = (t) => `${t.lang}.${t.sdh ? 'cc' : ''}${t.forced ? 'f' : ''}${t.auto ? 'a' : ''}.${t.label}`;

  /** The tracks of the video on screen: what the player downloaded for it, else what the page markup shows. */
  function currentSet(vid, { strict = false } = {}) {
    // bilibili ids carry the part ("BV…:2") while its track lists name the video only; Udemy's host names the
    // lecture "course/123456" and its caption list only "123456".
    const id = String(vid);
    const same = (a) => String(a) === id || String(a) === id.split(':')[0] || id.endsWith(`/${a}`);
    const byVid = vid && [...sets].reverse().find((s) => s.vid && same(s.vid));
    // strict: only a list downloaded on this page. Right after moving to another video the newest list can still be
    // the previous video's, so the caller waits a little for the new one before falling back to it.
    const here = [...sets].reverse().find((s) => s.page === location.pathname);
    const recent = on(/zdf\.de$/) ? zdfSet() : here || (strict ? null : sets[sets.length - 1]);
    const set = byVid || (on(/netflix\.com$/) ? sets.filter((s) => !s.vid || String(s.vid) === String(vid)).pop() : recent) || domSet();
    return set || { tracks: [] };
  }
  // The list the tracks answer came from, so the caption asked for next is read from that same list.
  const answered = new Map();

  // ZDF: while a video plays, the player already downloads the PTMD of the next one, and a new episode does not
  // always change the URL. The video file is named after its PTMD basename
  // (…/zdf/26/12/261206_dk_x_tex/4/261206_dk_x_tex_a1a2_….webm, also the DASH/HLS segments): that names the video
  // playing. It is published on <html data-sll-zdf> for sites-host.js, whose video id it becomes.
  const ZDF_MEDIA = /^https:\/\/(?!utstreaming\.|api\.)[^/]+\/(?:[^/]+\/)*zdf\/\d{2}\/\d{2}\/([\w-]+)\/\d+\//;
  let zdfLastMedia = '';
  function zdfPlaying() {
    const src = mainVideo()?.currentSrc || '';
    const fromSrc = ZDF_MEDIA.exec(src)?.[1];
    if (fromSrc) return fromSrc;
    if (zdfLastMedia) return zdfLastMedia;
    return sets.find((s) => s.page === location.pathname)?.vid || '';
  }
  function zdfSet() {
    const playing = zdfPlaying();
    return [...sets].reverse().find((s) => s.vid && s.vid === playing) || sets.find((s) => s.page === location.pathname) || sets[sets.length - 1];
  }
  if (on(/zdf\.de$/)) {
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          const base = ZDF_MEDIA.exec(e.name)?.[1];
          if (base) zdfLastMedia = base;
        }
      }).observe({ type: 'resource', buffered: true });
    } catch {}
    setInterval(() => {
      const playing = zdfPlaying();
      if (playing && document.documentElement.dataset.sllZdf !== playing) document.documentElement.dataset.sllZdf = playing;
    }, 500);
  }

  async function getText(url) {
    const res = await realFetch(url);
    if (!res.ok) throw new Error(`subtitles HTTP ${res.status}`);
    return res.text();
  }
  async function getAll(urls) {
    const out = new Array(urls.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(6, urls.length) }, async () => {
        while (next < urls.length) {
          const i = next++;
          out[i] = await getText(urls[i]);
        }
      }),
    );
    return out;
  }
  const stamp = (s) => {
    const ms = Math.max(0, Math.round(s * 1000));
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
  };

  async function textTrackVtt(index) {
    const t = mainVideo()?.textTracks[index];
    if (!t) throw new Error('the video has no such subtitle track any more');
    if (t.mode === 'disabled') t.mode = 'hidden'; // loads the cues without showing them
    for (let i = 0; i < 40 && !t.cues?.length; i++) await sleep(250);
    if (!t.cues?.length) throw new Error('the player has not loaded this subtitle track');
    return `WEBVTT\n\n${[...t.cues].map((c) => `${stamp(c.startTime)} --> ${stamp(c.endTime)}\n${c.text}`).join('\n\n')}`;
  }

  const ops = {
    async tracks({ vid }) {
      let set = { tracks: [] };
      for (let i = 0; i < 24 && !(set = currentSet(vid, { strict: true })).tracks?.length; i++) await sleep(250);
      for (let i = 0; i < 16 && !set.tracks?.length; i++) {
        set = currentSet(vid);
        if (!set.tracks?.length) await sleep(250);
      }
      if (set.tracks?.length) answered.set(String(vid), set);
      const tracks = set.tracks || [];
      return { tracks: tracks.map((t) => ({ key: keyOf(t), lang: t.lang, label: t.label, sdh: Boolean(t.sdh), forced: Boolean(t.forced), auto: Boolean(t.auto) })) };
    },
    async caption({ vid, key }) {
      const kept = answered.get(String(vid));
      const set = kept && sets.includes(kept) ? kept : currentSet(vid);
      const t = (set.tracks || []).find((x) => keyOf(x) === key);
      const lead = set.lead || 0; // Prime Video: the cues start after what plays before the programme
      if (!t) throw new Error('This subtitle track is no longer offered (play the video again)');
      if (t.textTrack != null) return { raw: await textTrackVtt(t.textTrack), format: 'vtt', lead };
      if (t.playlist) return { raw: joinVtt(await getAll(hlsSegmentUrls(await getText(t.playlist), t.playlist))), format: 'vtt', lead };
      if (t.parts) {
        const parts = [];
        for (const part of t.parts) parts.push(shiftVtt(joinVtt(await getAll(part.urls)), part.offset));
        return { raw: joinVtt(parts), format: t.format, lead };
      }
      return { raw: await getText(t.url), format: t.format, lead };
    },
    async seek({ seconds }) {
      const vp = window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
      const id = vp?.getAllPlayerSessionIds?.()?.[0];
      const player = id && vp.getVideoPlayerBySessionId(id);
      if (!player) throw new Error('Netflix player not found');
      player.seek(Math.round(seconds * 1000));
      return true;
    },
  };

  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.data?.sll !== 'site-req' || !ops[e.data.op]) return;
    const { id, op } = e.data;
    try {
      window.postMessage({ sll: 'site-res', id, ok: true, data: await ops[op](e.data) }, location.origin);
    } catch (err) {
      window.postMessage({ sll: 'site-res', id, ok: false, error: String(err?.message || err) }, location.origin);
    }
  });
})();
