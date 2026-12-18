// Free Google Translate web endpoints (no key). Pure fetch, so this runs in Node and in the
// browser extension alike.
//
// Subtitles are translated a whole line (sentence) at a time, many lines per request: the
// translate_a/t endpoint takes repeated `q` parameters and answers one translation per `q`,
// so lines never get merged or split and we never fall back to one request per line.

import { fetchRetry } from '../net.js';

const ENDPOINT = 'https://translate.googleapis.com/translate_a/t';
const MAX_LINES = 150;
const MAX_CHARS = 9000;
const PARALLEL = 2;
const RETRIES = 5;

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

function batches(texts) {
  const out = [];
  let current = [];
  let size = 0;
  for (const t of texts) {
    if (current.length && (current.length >= MAX_LINES || size + t.length > MAX_CHARS)) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(t);
    size += t.length + 3;
  }
  if (current.length) out.push(current);
  return out;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

// The connection to translate.googleapis.com sometimes stalls (connect timeout): fetchRetry cuts it and tries again.
export function createGoogleTranslator({ fetchImpl = (url, init) => fetchRetry(url, init), sleep = defaultSleep } = {}) {
  async function translateBatch(lines, from, to) {
    const body = new URLSearchParams();
    for (const l of lines) body.append('q', l);
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(`${ENDPOINT}?${new URLSearchParams({ client: 'gtx', sl: from, tl: to })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: body.toString(),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < RETRIES) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (!res.ok) throw new Error(`Google Translate HTTP ${res.status}`);
      const data = await res.json();
      // With a fixed source language each item is a string; with sl=auto it is [text, lang].
      const items = Array.isArray(data) ? data : [data];
      return lines.map((_, i) => {
        const item = items[i];
        return (Array.isArray(item) ? item[0] : item) ?? '';
      });
    }
  }

  return async function translate(texts, from, to) {
    const lines = texts.map((t) => t.replace(/\s*\n\s*/g, ' '));
    const parts = await mapLimit(batches(lines), PARALLEL, (group) => translateBatch(group, from, to));
    return parts.flat();
  };
}

/** Google Translate's free text-to-speech (MP3). Text is limited to ~200 chars per request. */
export function createGoogleSpeech({ fetchImpl = (...a) => fetch(...a) } = {}) {
  return async function speech(text, lang) {
    const qs = new URLSearchParams({ ie: 'UTF-8', client: 'tw-ob', tl: lang, q: text.slice(0, 200) });
    const res = await fetchImpl(`https://translate.google.com/translate_tts?${qs}`);
    if (!res.ok) throw new Error(`Google TTS HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
}
