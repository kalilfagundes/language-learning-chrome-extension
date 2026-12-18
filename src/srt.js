// Minimal SRT / WebVTT parsing and SRT serialization.
// A cue is { start: ms, end: ms, text: string } where text may span lines.

// Hours are optional in WebVTT ("01:02.500").
const TIME = /(?:(\d+):)?(\d{2}):(\d{2})[,.](\d{1,3})/;

function toMs(stamp) {
  const m = TIME.exec(stamp);
  if (!m) return null;
  const [, h, min, s, frac] = m;
  return ((+(h || 0) * 60 + +min) * 60 + +s) * 1000 + +frac.padEnd(3, '0');
}

function fromMs(ms) {
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

// WebVTT escapes (Netflix writes &lrm; before right-to-left lines).
const ENTITIES = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", lrm: '', rlm: '' };
const decodeEntities = (t) => t.replace(/&(#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(+e.slice(1)) : ENTITIES[e.toLowerCase()] ?? m));

export function parseSubtitles(raw) {
  const text = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const cues = [];
  // A separator line may hold stray spaces or a no-break space (hand-made and OCR files): it still ends the cue.
  for (const block of text.split(/\n[ \t\u00a0\ufeff]*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;
    const [a, b] = lines[timingIdx].split('-->');
    const start = toMs(a);
    const end = toMs(b);
    if (start === null || end === null) continue;
    const body = decodeEntities(lines.slice(timingIdx + 1).join('\n')).trim();
    if (body) cues.push({ start, end, text: body });
  }
  return cues;
}

export function serializeSrt(cues) {
  return cues
    // A blank line inside the text would end the cue when the file is read back.
    .map((c, i) => `${i + 1}\n${fromMs(c.start)} --> ${fromMs(c.end)}\n${String(c.text).replace(/\n\s*\n/g, '\n')}\n`)
    .join('\n');
}

// Strip formatting so text is clean for translation / display.
export function plainText(text) {
  return text
    .replace(/\{\\[^}]*\}/g, '') // ASS override tags like {\an8}
    .replace(/<[^>]+>/g, '') // HTML-ish tags
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
