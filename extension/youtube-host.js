// YouTube content script: the same overlay as on Stremio, with the video's own caption tracks as learning
// subtitles. The player API lives in the page's world, so youtube-main.js answers for it over postMessage.

const ytPending = new Map();
let ytSeq = 0;
window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.sll !== 'yt-res') return;
  const p = ytPending.get(e.data.id);
  if (!p) return;
  ytPending.delete(e.data.id);
  if (e.data.ok) p.resolve(e.data.data);
  else p.reject(new Error(e.data.error || 'YouTube request failed'));
});
function ytMain(op, args = {}, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const id = ++ytSeq;
    ytPending.set(id, { resolve, reject });
    window.postMessage({ sll: 'yt-req', id, op, ...args }, location.origin);
    setTimeout(() => ytPending.delete(id) && reject(new Error('YouTube did not answer (reload the tab)')), timeoutMs);
  });
}

// Tracks and title of each video, asked once.
const ytMeta = new Map();
function ytMetaFor(videoId) {
  if (!ytMeta.has(videoId)) {
    ytMeta.set(videoId, ytMain('tracks', { videoId }).catch((err) => {
      ytMeta.delete(videoId);
      throw err;
    }));
  }
  return ytMeta.get(videoId);
}

/** The json3 caption file of a source, fetched like the player does (same origin, with its token). */
async function ytCaption(src) {
  const track = parseYouTubeSourceId(src);
  if (!track) throw new Error('not a YouTube caption track');
  const found = await ytMain('caption', track);
  if (found.raw) return found.raw; // the player already downloaded this very track
  const res = await fetch(youtubeCaptionUrl(found.url, track), { credentials: 'include' });
  if (res.status === 429 && track.tlang) {
    // YouTube rations its machine translation of captions (its own player gets the same answer).
    throw new Error('YouTube is not translating captions right now (too many requests). Try again later, or pick a video with captions in this language.');
  }
  if (!res.ok) throw new Error(`YouTube captions HTTP ${res.status}`);
  const raw = await res.text();
  if (!raw.trim()) throw new Error('YouTube sent empty captions; play the video for a moment and try again');
  return raw;
}

// YouTube's own captions would sit under the learning subtitles: hide them while ours are showing.
const ytStyle = document.createElement('style');
ytStyle.textContent = `
  html.sll-yt-learning body:has(.sll-root .sll-subs:not([style*="none"])) .ytp-caption-window-container { display: none !important; }
`;
document.documentElement.append(ytStyle);

/**
 * The overlay's env on YouTube: `base` (the extension bridge, or the dev server in public/dev-youtube.js) plus the
 * YouTube parts. `transcriptFrom(src, mode, raw)` hands the caption file to whoever builds the transcript.
 */
function youtubeEnv(base, transcriptFrom) {
  return {
    ...base,
    locate() {
      const videoId = youtubeVideoId(location);
      if (!videoId) return null;
      const video =
        document.querySelector('#movie_player video.html5-main-video') ||
        document.querySelector('.html5-video-player:not(ytd-video-preview *) video');
      return { info: { type: 'youtube', id: videoId, videoId }, video };
    },
    // Ads play in the same <video>: hide the subtitles and leave loop / auto-pause alone until the video is back.
    suspended: () => Boolean(document.querySelector('#movie_player.ad-showing')),
    onNavigate: (check) => document.addEventListener('yt-navigate-finish', check),
    resumeUrl(at) {
      const videoId = youtubeVideoId(location);
      return videoId ? `https://www.youtube.com/watch?v=${videoId}&t=${at}s` : location.href;
    },
    async mediaTitle(type, id, videoId) {
      const meta = await ytMetaFor(videoId);
      return meta.author ? `${meta.title} · ${meta.author}` : meta.title;
    },
    async sources(type, videoId) {
      const [meta, s] = await Promise.all([ytMetaFor(videoId), base.settings()]);
      const list = youtubeSources(videoId, meta, s.learnIso, s.learnName);
      document.documentElement.classList.toggle('sll-yt-learning', list.length > 0);
      return list;
    },
    async transcript(src, mode) {
      return transcriptFrom(src, mode, await ytCaption(src));
    },
  };
}
