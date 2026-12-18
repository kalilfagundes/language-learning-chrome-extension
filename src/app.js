import fs from 'node:fs';
import nodePath from 'node:path';
import { decodeConfig } from './config.js';
import { LANGUAGES } from './languages.js';
import { matchesLanguage, translatorCode } from './languages.js';
import { buildLearningSubtitle, buildTranscript } from './pipeline.js';
import { createVocabStore, toCsv } from './vocab-store.js';
import { episodeWords } from './episode-words.js';
import { captionCues, isPageSource } from './captions.js';
import { serializeSrt } from './srt.js';

/** Hosts on this computer or the local network: the server never downloads from them for a caller. */
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[.*\])$/i;

/**
 * A subtitle source: a file URL, or a page source (YouTube, streaming sites) whose file the page posted. A URL on a
 * private address is only accepted from one of the configured subtitle addons (someone may run one locally).
 */
function validSrc(src, deps) {
  if (!src) return false;
  if (isPageSource(src)) return true;
  if (!/^https?:\/\//.test(src)) return false;
  let host;
  try {
    host = new URL(src).hostname;
  } catch {
    return false;
  }
  if (!PRIVATE_HOST.test(host)) return true;
  return (deps.subtitleAddons || []).some((a) => {
    try {
      return new URL(a).hostname === host;
    } catch {
      return false;
    }
  });
}

/** Web apps of Stremio that call the addon from the browser; more can be added with ALLOWED_ORIGINS. */
export const STREMIO_ORIGINS = ['https://web.stremio.com', 'https://app.strem.io', 'https://web.strem.io', 'https://staging.strem.io'];
const MAX_PAGE_CAPTIONS = 50;

const ADDON_ID = 'org.community.language-learning';
const VERSION = '0.1.0';
const MAX_SOURCES = 3;

export const TRACK_MODES = {
  dual: '🎓 Bilingual',
  sentences: '🎓 Bilingual · whole sentences',
  annotated: '🎓 Saved words',
};

function manifest(configured) {
  return {
    id: ADDON_ID,
    version: VERSION,
    name: 'Language Learning',
    description:
      'Learn languages while you watch: bilingual subtitles, whole-sentence mode, saved-word highlights, ' +
      'a Learning Player with hover translation, and spaced-repetition flashcards.',
    resources: ['subtitles', 'stream'],
    types: ['movie', 'series'],
    idPrefixes: ['tt'],
    catalogs: [],
    behaviorHints: { configurable: true, configurationRequired: !configured },
  };
}

/**
 * @param {object} deps
 * @param {(texts: string[], from: string, to: string) => Promise<string[]>} deps.translate
 * @param {(url: string) => Promise<any>} deps.fetchJson
 * @param {(url: string) => Promise<string>} deps.fetchText
 * @param {string[]} deps.subtitleAddons
 * @param {string} deps.dataDir
 */
export function createApp(deps) {
  const now = deps.now ?? Date.now;
  const store = createVocabStore(deps.dataDir, now);
  // Like the extension background: caption files posted by a page (POST /api/captions), read back by src.
  const pageCaptions = new Map();
  const allowedOrigins = new Set([...STREMIO_ORIGINS, ...(deps.allowedOrigins || [])]);
  const fetchText = async (src) => {
    if (!isPageSource(src)) return deps.fetchText(src);
    if (!pageCaptions.has(src)) throw new Error('Open this video in its player again to load its subtitles');
    return pageCaptions.get(src);
  };
  return async function handle(req, res) {
    try {
      await route(req, res, { ...deps, fetchText, pageCaptions, store, now, allowedOrigins });
    } catch (err) {
      console.error(err);
      send(res, 500, { error: String(err.message || err) });
    }
  };
}

function originOf(req) {
  const proto = req.headers['x-forwarded-proto']?.split(',')[0] || (req.socket.encrypted ? 'https' : 'http');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

/**
 * Where a browser request comes from: 'self' (this server's own pages, or no browser at all, like the Stremio apps),
 * 'allowed' (Stremio's web apps), or 'other' (any other website).
 */
function callerOf(req, allowedOrigins) {
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  if (origin && origin !== 'null' && origin === originOf(req)) return 'self';
  if (origin && allowedOrigins.has(origin)) return 'allowed';
  if (!origin && (!site || site === 'same-origin' || site === 'none')) return 'self';
  return 'other';
}

async function route(req, res, deps) {
  const url = new URL(req.url, 'http://local');
  let parts;
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return send(res, 400, { error: 'bad address' });
  }
  const caller = callerOf(req, deps.allowedOrigins);

  if (req.method === 'OPTIONS') {
    // Only Stremio's web apps (and this server's pages) may make non-simple calls; Chrome asks before a public site
    // reaches a local server, and only they get a yes.
    if (caller === 'other') return send(res, 403, '');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    return send(res, 204, '');
  }

  if (parts.length === 1 && parts[0] === 'manifest.json') return send(res, 200, manifest(false));
  if (parts.length === 0) return redirect(res, '/configure');
  if (parts.length === 1 && parts[0] === 'configure') return serveFile(res, deps.publicDir, 'configure.html');
  if (parts.length === 1 && parts[0] === 'languages.json') return send(res, 200, { languages: LANGUAGES });
  if (parts.length === 2 && parts[0] === 'lib' && parts[1] === 'srs.js') return serveFile(res, deps.srcDir, 'srs.js');
  if (parts.length === 1 && /^[\w-]+\.(html|css|js|svg|png|mp4)$/.test(parts[0])) return serveFile(res, deps.publicDir, parts[0], req);

  const cfg = parts.length > 1 ? decodeConfig(parts[0]) : null;
  if (!cfg) return send(res, 404, { error: 'not found' });
  // Everything below downloads, translates or stores data: other websites must not use this server as a proxy.
  if (caller === 'other') return send(res, 403, { error: 'This addon only answers Stremio and its own pages.' });

  const cfgSegment = parts[0];
  const rest = parts.slice(1);
  const ctx = { req, res, url, cfg, cfgSegment, origin: originOf(req), deps };

  if (rest.length === 1 && rest[0] === 'manifest.json') return send(res, 200, manifest(true));
  if (rest.length === 1 && rest[0] === 'configure') return redirect(res, `/configure#${cfgSegment}`);

  // Stremio resource routes: /subtitles/:type/:id.json or /subtitles/:type/:id/:extra.json
  if (rest[0] === 'subtitles' && (rest.length === 3 || rest.length === 4)) {
    return subtitlesHandler(ctx, rest[1], stripJson(rest[2]), rest[3] && stripJson(rest[3]));
  }

  if (rest[0] === 'stream' && (rest.length === 3 || rest.length === 4)) {
    return streamHandler(ctx, rest[1], stripJson(rest[2]));
  }

  if (rest[0] === 'track' && rest.length === 2) {
    return trackHandler(ctx, rest[1].replace(/\.srt$/, ''));
  }

  if (rest[0] === 'api') return apiHandler(ctx, rest.slice(1));

  return send(res, 404, { error: 'not found' });
}

async function readBody(req, limit = 1e6) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

async function apiHandler(ctx, path) {
  const { req, res, cfg, deps } = ctx;
  const { store } = deps;
  const method = req.method;

  const from = translatorCode(cfg.learn);
  const to = translatorCode(cfg.native);

  if (path[0] === 'translate' && method === 'GET') {
    const q = (ctx.url.searchParams.get('q') || '').trim().slice(0, 1000);
    if (!q) return send(res, 400, { error: 'missing q' });
    const [translation] = await deps.translate([q], from, to);
    return send(res, 200, { translation });
  }

  if (path[0] === 'tts' && method === 'GET') {
    const q = (ctx.url.searchParams.get('q') || '').trim().slice(0, 200);
    if (!q) return send(res, 400, { error: 'missing q' });
    if (!deps.speech) return send(res, 501, { error: 'tts not configured' });
    const audio = await deps.speech(q, from); // always the learned language
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return send(res, 200, audio, 'audio/mpeg');
  }

  if (path[0] === 'sources' && path.length === 3 && method === 'GET') {
    const [, type, id] = path;
    const sources = await findSourceSubtitles(ctx, type, id);
    return send(res, 200, { sources: sources.map(({ id: sid, url, lang }) => ({ id: sid, url, lang })) });
  }

  if (path[0] === 'captions' && method === 'POST') {
    const { src, raw, format } = await readBody(req, 16e6);
    if (!isPageSource(src) || typeof raw !== 'string') return send(res, 400, { error: 'src and raw are required' });
    const cues = captionCues(raw, format || undefined);
    if (!cues.length) return send(res, 422, { error: 'This subtitle track is empty' });
    deps.pageCaptions.delete(src);
    deps.pageCaptions.set(src, serializeSrt(cues));
    // Only the last few videos are kept (oldest first out).
    while (deps.pageCaptions.size > MAX_PAGE_CAPTIONS) deps.pageCaptions.delete(deps.pageCaptions.keys().next().value);
    return send(res, 200, { cues: cues.length });
  }

  if (path[0] === 'transcript' && method === 'GET') {
    const src = ctx.url.searchParams.get('src');
    const mode = ctx.url.searchParams.get('mode') === 'sentences' ? 'sentences' : 'dual';
    if (!validSrc(src, deps)) return send(res, 400, { error: 'missing src' });
    const cues = await buildTranscript(await deps.fetchText(src), { mode, translate: (texts) => deps.translate(texts, from, to) });
    return send(res, 200, { cues });
  }

  if (path[0] === 'episode-words' && method === 'GET') {
    const src = ctx.url.searchParams.get('src');
    if (!validSrc(src, deps)) return send(res, 400, { error: 'missing src' });
    const cues = await buildTranscript(await deps.fetchText(src), { mode: 'dual', translate: async (t) => t.map(() => '') });
    const saved = new Set(cfg.user ? store.list(cfg.user).map((w) => w.word) : []);
    const list = episodeWords(cues, { lang: from, saved, limit: 150 });
    const translations = await deps.translate(list.map((w) => w.word), from, to);
    return send(res, 200, { words: list.map((w, i) => ({ ...w, translation: translations[i] })) });
  }

  if (path[0] === 'vocab.csv' && method === 'GET') {
    return send(res, 200, toCsv(store.list(cfg.user)), 'text/csv; charset=utf-8');
  }

  if (path[0] === 'vocab') {
    if (!cfg.user) return send(res, 400, { error: 'config has no user id' });
    if (path.length === 1 && method === 'GET') return send(res, 200, { words: store.list(cfg.user) });
    if (path.length === 1 && method === 'POST') {
      const body = await readBody(req);
      if (!body.word || typeof body.word !== 'string') return send(res, 400, { error: 'word is required' });
      return send(res, 201, { word: store.save(cfg.user, body) });
    }
    if (path.length === 2 && method === 'DELETE') {
      store.remove(cfg.user, path[1]);
      return send(res, 200, { ok: true });
    }
    if (path.length === 3 && path[2] === 'review' && method === 'POST') {
      const { grade } = await readBody(req);
      const entry = store.review(cfg.user, path[1], grade);
      if (!entry) return send(res, 404, { error: 'unknown word' });
      return send(res, 200, { word: entry });
    }
  }

  return send(res, 404, { error: 'not found' });
}

function stripJson(s) {
  return s.replace(/\.json$/, '');
}

async function findSourceSubtitles({ cfg, deps }, type, id, extra) {
  const suffix = extra ? `/${extra}` : '';
  const lists = await Promise.allSettled(
    deps.subtitleAddons.map((addon) => deps.fetchJson(`${addon}/subtitles/${type}/${encodeURIComponent(id).replace(/%3A/gi, ":")}${suffix}.json`)),
  );
  // Every addon failed (network down, timeouts): say so, instead of "no subtitles" that Stremio would cache for an hour.
  if (lists.length && lists.every((r) => r.status === 'rejected')) throw lists[0].reason;
  return lists
    .filter((r) => r.status === 'fulfilled')
    .flatMap((r) => r.value?.subtitles ?? [])
    .filter((s) => s?.url && matchesLanguage(s.lang, cfg.learn));
}

async function subtitlesHandler(ctx, type, id, extra) {
  const sources = (await findSourceSubtitles(ctx, type, id, extra)).slice(0, MAX_SOURCES);
  const subtitles = sources.flatMap((src, i) =>
    Object.entries(TRACK_MODES).map(([mode, label]) => ({
      id: `learn-${mode}-${src.id ?? i}`,
      url: `${ctx.origin}/${ctx.cfgSegment}/track/${mode}.srt?src=${encodeURIComponent(src.url)}`,
      lang: sources.length > 1 ? `${label} #${i + 1}` : label,
    })),
  );
  return send(ctx.res, 200, { subtitles, cacheMaxAge: 3600 });
}

async function streamHandler({ res, cfg, cfgSegment, origin, deps }, type, id) {
  const playerUrl = (params) => `${origin}/player.html#${new URLSearchParams({ cfg: cfgSegment, type, id, ...params })}`;

  const results = await Promise.allSettled(
    cfg.streams.map((addon) => deps.fetchJson(`${addon}/stream/${type}/${encodeURIComponent(id).replace(/%3A/gi, ":")}.json`)),
  );
  const direct = results
    .filter((r) => r.status === 'fulfilled')
    .flatMap((r) => r.value?.streams ?? [])
    .filter((s) => typeof s?.url === 'string' && /^https?:\/\//.test(s.url));

  const streams = direct.map((s) => ({
    name: '🎓 Learn',
    title: [s.name, s.title || s.description].filter(Boolean).join('\n'),
    externalUrl: playerUrl({ video: s.url }),
  }));
  streams.push({
    name: '🎓 Learn',
    title: 'Transcript & vocabulary (no video)',
    externalUrl: playerUrl({}),
  });
  return send(res, 200, { streams, cacheMaxAge: 600 });
}

async function trackHandler({ res, url, cfg, deps }, mode) {
  if (!(mode in TRACK_MODES)) return send(res, 404, { error: 'unknown mode' });
  const src = url.searchParams.get('src');
  if (!validSrc(src, deps)) return send(res, 400, { error: 'missing src' });

  const raw = await deps.fetchText(src);
  const from = translatorCode(cfg.learn);
  const to = translatorCode(cfg.native);
  const srt = await buildLearningSubtitle(raw, {
    mode,
    translate: (texts) => deps.translate(texts, from, to),
    vocabulary: cfg.user ? deps.store.list(cfg.user) : [],
    translationFirst: cfg.translationFirst,
  });
  return send(res, 200, srt, 'application/x-subrip; charset=utf-8');
}

const MIME = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', mp4: 'video/mp4' };

function serveFile(res, dir, name, req) {
  if (!dir) return send(res, 404, { error: 'not found' });
  const file = nodePath.join(dir, nodePath.basename(name));
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: 'not found' });
    const type = MIME[nodePath.extname(file).slice(1)] || 'application/octet-stream';
    // Videos (dev pages) need byte ranges: Chrome seeks in an mp4 by asking for parts of it.
    const range = type.startsWith('video/') && /^bytes=(\d*)-(\d*)$/.exec(req?.headers.range || '');
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
      if (start >= data.length || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${data.length}` });
        return res.end();
      }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Access-Control-Allow-Origin': '*' });
      return res.end(data.subarray(start, end + 1));
    }
    if (type.startsWith('video/')) res.setHeader('Accept-Ranges', 'bytes');
    send(res, 200, data, type);
  });
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

export function send(res, status, body, contentType) {
  const isString = typeof body === 'string' || Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': contentType || (isString ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8'),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  });
  res.end(isString ? body : JSON.stringify(body));
}
