import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createGoogleTranslator, createGoogleSpeech } from './translators/google.js';
import { cachedTranslator, cachedFetcher } from './cache.js';
import { fetchRetry } from './net.js';

const googleSpeech = createGoogleSpeech();
const speechCache = cachedFetcher((key) => googleSpeech(key.slice(key.indexOf('|') + 1), key.slice(0, key.indexOf('|'))), 500);

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 7000;
const HOST = process.env.HOST || '127.0.0.1';
const UA = { 'User-Agent': 'language-learning-chrome-extension/0.1' };

async function getOk(url) {
  const res = await fetchRetry(url, { headers: UA });
  if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status}`);
  return res;
}

// Subtitle files are a few hundred KB; anything far larger is not one and is not buffered whole.
const MAX_FILE = 20 * 1024 * 1024;
async function textUpTo(res, limit = MAX_FILE) {
  if (Number(res.headers.get('content-length')) > limit) throw new Error('subtitle file too large');
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw new Error('subtitle file too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const app = createApp({
  translate: cachedTranslator(createGoogleTranslator()),
  speech: async (text, lang) => Buffer.from(await speechCache(`${lang}|${text}`)),
  fetchJson: cachedFetcher(async (url) => (await getOk(url)).json(), 500),
  fetchText: cachedFetcher(async (url) => textUpTo(await getOk(url)), 100),
  subtitleAddons: (process.env.SUBTITLE_ADDONS || 'https://opensubtitles-v3.strem.io').split(',').map((s) => s.trim().replace(/\/manifest\.json$|\/$/g, '')),
  dataDir: process.env.DATA_DIR || path.join(here, '..', 'data'),
  publicDir: path.join(here, '..', 'public'),
  srcDir: here,
  // Extra browser origins allowed to call the addon (for example https://www.youtube.com for the dev pages).
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
});

function withLogging(handler) {
  return (req, res) => {
    const t0 = Date.now();
    res.on('finish', () => {
      // Hide the config segment (it carries the user id) in logs.
      const shown = req.url.replace(/^\/[A-Za-z0-9_-]{20,}\//, '/<cfg>/').slice(0, 160);
      console.log(`${req.method} ${shown} → ${res.statusCode} (${Date.now() - t0} ms)`);
    });
    return handler(req, res);
  };
}

http.createServer(withLogging(app)).listen(PORT, HOST, () => {
  console.log(`Language Learning addon running at http://${HOST}:${PORT}/configure`);
});
