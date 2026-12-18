// TTML / DFXP subtitles (Netflix, Prime Video and other streaming sites) as cues { start, end, text } in ms.
// A small tolerant parser without a DOM: it also runs in Node tests and is concatenated into content scripts.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function attr(tag, name) {
  const m = new RegExp(`\\s(?:[\\w-]+:)?${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[2] ?? m[3]) : null;
}

/** A TTML time expression in ms: "00:00:01.234", "00:00:01:12" (frames), "12.5s", "1234ms", "15000000t". */
export function ttmlTime(value, { tickRate = 10000000, frameRate = 30 } = {}) {
  const v = String(value || '').trim();
  let m = /^(\d+):(\d{2}):(\d{2})(?:([.,])(\d+)|:(\d+(?:\.\d+)?))?$/.exec(v);
  if (m) {
    const [, h, min, s, , frac, frames] = m;
    let ms = ((+h * 60 + +min) * 60 + +s) * 1000;
    if (frac) ms += Math.round(Number(`0.${frac}`) * 1000);
    if (frames) ms += Math.round((Number(frames) / frameRate) * 1000);
    return ms;
  }
  m = /^(\d+(?:\.\d+)?)(h|m|s|ms|f|t)$/.exec(v);
  if (!m) return null;
  const n = Number(m[1]);
  return Math.round({ h: n * 3600000, m: n * 60000, s: n * 1000, ms: n, f: (n / frameRate) * 1000, t: (n / tickRate) * 1000 }[m[2]]);
}

/** Cues from a TTML / DFXP document. */
export function parseTtml(xml) {
  const doc = String(xml || '');
  const root = /<(?:[\w-]+:)?tt[\s>][^>]*>/i.exec(doc)?.[0] || '';
  const tickRate = Number(attr(root, 'tickRate')) || 10000000;
  const frameRate = (Number(attr(root, 'frameRate')) || 30) * (Number(String(attr(root, 'frameRateMultiplier') || '1 1').split(/\s+/).reduce((a, b) => a / b)) || 1);
  const opts = { tickRate, frameRate };
  const cues = [];
  // Opening and closing tags are searched separately and the scan stops at the first <p> that is never closed,
  // so a malformed file costs one pass instead of one pass per unclosed <p>.
  const open = /<(?:[\w-]+:)?p\b([^>]*)>/gi;
  const close = /<\/(?:[\w-]+:)?p\s*>/gi;
  let o;
  while ((o = open.exec(doc))) {
    close.lastIndex = open.lastIndex;
    const c = close.exec(doc);
    if (!c) break;
    const m = [null, o[1], doc.slice(open.lastIndex, c.index)];
    open.lastIndex = close.lastIndex;
    const tag = m[1];
    const start = ttmlTime(attr(tag, 'begin'), opts);
    let end = ttmlTime(attr(tag, 'end'), opts);
    const dur = ttmlTime(attr(tag, 'dur'), opts);
    if (start === null) continue;
    if (end === null && dur !== null) end = start + dur;
    if (end === null) continue;
    const text = decode(
      // Line breaks and indentation in the XML source are only whitespace (TTML collapses them); <br/> is the line break.
      m[2]
        .replace(/\s+/g, ' ')
        .replace(/<(?:[\w-]+:)?br\b[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/ *\n */g, '\n')
        .replace(/ {2,}/g, ' '),
    ).trim();
    if (text) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}
