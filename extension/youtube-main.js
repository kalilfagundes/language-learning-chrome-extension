// Runs in YouTube's own page world (manifest "world": "MAIN"), where the player API lives. Answers two
// questions from the YouTube content script over window.postMessage:
//   tracks  → the caption tracks of the current video (and the title)
//   caption → a caption request the player made itself: YouTube rejects caption downloads without the
//             proof-of-origin token ("pot") the player adds, and the token works for any language of the video.
//             When the player already downloaded that very track, its response comes along (no second download).
(() => {
  if (window.__sllYouTube) return;
  window.__sllYouTube = true;

  const playerUrls = new Map(); // videoId → the latest caption URL the player requested (with its token)
  const responses = new Map(); // caption URL → the json3 the player received (last few)
  const remember = (name, body) => {
    if (!name || !name.includes('/api/timedtext')) return;
    try {
      const u = new URL(name, location.href);
      if (u.searchParams.get('pot') && u.searchParams.get('v')) playerUrls.set(u.searchParams.get('v'), u.href);
      if (body && /^\s*\{/.test(body) && body.includes('"events"')) {
        responses.set(u.href, body);
        while (responses.size > 6) responses.delete(responses.keys().next().value);
      }
    } catch {}
  };
  // The player downloads captions with XHR: keep the URL (token) and the response.
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    if (/\/api\/timedtext/.test(String(url))) {
      this.addEventListener('load', () => {
        let body = '';
        try {
          body = this.responseType === '' || this.responseType === 'text' ? this.responseText : '';
        } catch {}
        remember(this.responseURL || String(url), body);
      });
    }
    return open.call(this, method, url, ...rest);
  };
  // Resource timing as a fallback (another request path, or a request made before this script ran).
  try {
    new PerformanceObserver((list) => list.getEntries().forEach((e) => remember(e.name))).observe({ type: 'resource', buffered: true });
  } catch {}

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // The watch-page player; the muted previews on the home page are players too and are skipped.
  const player = () => {
    const all = [...document.querySelectorAll('#movie_player, .html5-video-player')].filter(
      (p) => typeof p.getPlayerResponse === 'function' && !p.closest('ytd-video-preview'),
    );
    return all.find((p) => p.id === 'movie_player') || all[0] || null;
  };
  const text = (t) => t?.simpleText || (t?.runs || []).map((r) => r.text).join('') || '';
  const same = (url, { videoId, lang, kind = '', tlang = '' }) => {
    const p = new URL(url).searchParams;
    return p.get('v') === videoId && p.get('lang') === lang && (p.get('kind') || '') === kind && (p.get('tlang') || '') === tlang;
  };

  /** The player response of this video (right after navigating, the player may still hold the previous one). */
  async function responseFor(videoId) {
    for (let i = 0; i < 60; i++) {
      const r = player()?.getPlayerResponse?.();
      if (r?.videoDetails?.videoId === videoId) return r;
      await sleep(250);
    }
    throw new Error('the YouTube player is not ready');
  }

  // Switching captions on makes YouTube remember the language for the next videos: put its memory back too.
  const PREFS = 'yt-player-caption-language-preferences';
  const readPrefs = () => {
    try {
      return sessionStorage.getItem(PREFS);
    } catch {
      return null;
    }
  };
  const writePrefs = (value) => {
    try {
      if (value === null) sessionStorage.removeItem(PREFS);
      else sessionStorage.setItem(PREFS, value);
    } catch {}
  };

  async function tokenUrl(videoId, lang, kind) {
    if (playerUrls.has(videoId)) return playerUrls.get(videoId);
    // No caption request yet: switch the player's captions on for a moment, then put everything back.
    await responseFor(videoId);
    const p = player();
    const before = p.getOption?.('captions', 'track') || {};
    const prefs = readPrefs();
    try {
      p.loadModule?.('captions');
      p.setOption('captions', 'track', kind ? { languageCode: lang, kind } : { languageCode: lang });
      for (let i = 0; i < 40 && !playerUrls.has(videoId); i++) await sleep(200);
    } finally {
      p.setOption('captions', 'track', before.languageCode ? before : {});
      writePrefs(prefs);
    }
    if (!playerUrls.has(videoId)) throw new Error('YouTube did not load its captions (is an ad playing?)');
    return playerUrls.get(videoId);
  }

  const ops = {
    async tracks({ videoId }) {
      const r = await responseFor(videoId);
      const list = r.captions?.playerCaptionsTracklistRenderer || {};
      return {
        title: r.videoDetails.title || '',
        author: r.videoDetails.author || '',
        tracks: (list.captionTracks || []).map((t) => ({
          lang: t.languageCode,
          kind: t.kind || '',
          name: text(t.name) || t.languageCode,
          translatable: Boolean(t.isTranslatable),
        })),
        translationLanguages: (list.translationLanguages || []).map((l) => ({ lang: l.languageCode, name: text(l.languageName) })),
      };
    },

    async caption(track) {
      for (const [url, raw] of responses) if (same(url, track)) return { url, raw };
      return { url: await tokenUrl(track.videoId, track.lang, track.kind), raw: null };
    },
  };

  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.data?.sll !== 'yt-req' || !ops[e.data.op]) return;
    const { id, op } = e.data;
    try {
      window.postMessage({ sll: 'yt-res', id, ok: true, data: await ops[op](e.data) }, location.origin);
    } catch (err) {
      window.postMessage({ sll: 'yt-res', id, ok: false, error: String(err?.message || err) }, location.origin);
    }
  });
})();
