// Books for the bilingual reader: EPUB (a ZIP of XHTML chapters) and plain text.
// No dependencies: ZIP entries are inflated with the platform's DecompressionStream.

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Map of file name → bytes, read through the ZIP central directory. */
export async function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a ZIP/EPUB file');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(dataStart, dataStart + size);
    files.set(name, { method, raw });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    has: (name) => files.has(name),
    async text(name) {
      const f = files.get(name);
      if (!f) return null;
      return decoder.decode(f.method === 8 ? await inflateRaw(f.raw) : f.raw);
    },
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const clean = (html) => decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

function chapterFromXhtml(xhtml) {
  const body = xhtml.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '');
  const title = clean(body.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1] || '');
  const paragraphs = [...body.matchAll(/<(p|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => clean(m[2])).filter(Boolean);
  return { title, paragraphs };
}

function resolve(base, href) {
  const parts = base.split('/').slice(0, -1);
  for (const seg of decodeURIComponent(href.split('#')[0]).split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

export async function readEpub(bytes) {
  const zip = await readZip(bytes);
  const container = await zip.text('META-INF/container.xml');
  const opfPath = container?.match(/full-path="([^"]+)"/)?.[1];
  if (!opfPath) throw new Error('Invalid EPUB: no package file');
  const opf = await zip.text(opfPath);
  const title = clean(opf.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i)?.[1] || '');
  const manifest = new Map([...opf.matchAll(/<item\b[^>]*>/gi)].map((m) => [m[0].match(/id="([^"]+)"/)?.[1], m[0].match(/href="([^"]+)"/)?.[1]]));
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/gi)].map((m) => m[1]);
  const chapters = [];
  for (const id of spine) {
    const href = manifest.get(id);
    if (!href) continue;
    const xhtml = await zip.text(resolve(opfPath, href));
    if (!xhtml) continue;
    const chapter = chapterFromXhtml(xhtml);
    if (chapter.paragraphs.length) chapters.push(chapter);
  }
  return { title, chapters };
}

export function textToParagraphs(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
}

/** Word documents: paragraphs from word/document.xml, a new chapter at each heading. */
export async function readDocx(bytes) {
  const zip = await readZip(bytes);
  const xml = await zip.text('word/document.xml');
  if (!xml) throw new Error('Invalid DOCX: no document');
  const core = (await zip.text('docProps/core.xml')) || '';
  const title = clean(core.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i)?.[1] || '');
  const chapters = [{ title: '', paragraphs: [] }];
  for (const [, para] of xml.matchAll(/<w:p[ >]([\s\S]*?)<\/w:p>/g)) {
    const text = decodeEntities([...para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/<w:pStyle w:val="(Heading|Title)\w*"/i.test(para)) chapters.push({ title: text, paragraphs: [] });
    else chapters.at(-1).paragraphs.push(text);
  }
  return { title, chapters: chapters.filter((c) => c.paragraphs.length || c.title) };
}

// ---------- Kindle (MOBI / AZW3, DRM-free) ----------

/** PalmDOC decompression (LZ77 variant used by MOBI text records). */
function palmDocDecompress(data) {
  const out = [];
  for (let i = 0; i < data.length; ) {
    const c = data[i++];
    if (c >= 1 && c <= 8) for (let k = 0; k < c && i < data.length; k++) out.push(data[i++]);
    else if (c < 0x80) out.push(c);
    else if (c >= 0xc0) out.push(0x20, c ^ 0x80);
    else {
      const pair = ((c << 8) | data[i++]) & 0x3fff;
      const distance = pair >> 3;
      const length = (pair & 7) + 3;
      for (let k = 0; k < length; k++) out.push(out[out.length - distance]);
    }
  }
  return Uint8Array.from(out);
}

/** Size of the trailing entries MOBI appends to each text record (extra data flags). */
function trailingSize(record, flags) {
  let size = 0;
  for (let bit = 15; bit >= 1; bit--) {
    if (!(flags & (1 << bit))) continue;
    // Backward-encoded variable-length integer at the end of the (remaining) record.
    let value = 0;
    let shift = 0;
    for (let p = record.length - size - 1, n = 0; p >= 0 && n < 4; p--, n++) {
      const b = record[p];
      value |= (b & 0x7f) << shift;
      shift += 7;
      if (b & 0x80) break;
    }
    size += value;
  }
  if (flags & 1) size += (record[record.length - size - 1] & 3) + 1; // multibyte overlap
  return size;
}

export async function readMobi(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(76);
  const offsets = Array.from({ length: count }, (_, i) => view.getUint32(78 + i * 8));
  const record = (i) => bytes.subarray(offsets[i], i + 1 < count ? offsets[i + 1] : bytes.length);
  const r0 = record(0);
  const h = new DataView(r0.buffer, r0.byteOffset, r0.byteLength);
  const compression = h.getUint16(0);
  const textRecords = h.getUint16(8);
  if (h.getUint16(12) !== 0) throw new Error('This book is DRM-protected and cannot be opened.');
  if (compression === 17480) throw new Error('This Kindle book uses HUFF/CDIC compression, which is not supported.');
  const isMobi = String.fromCharCode(...r0.subarray(16, 20)) === 'MOBI';
  const headerLength = isMobi ? h.getUint32(20) : 0;
  const encoding = isMobi && h.getUint32(28) === 1252 ? 'windows-1252' : 'utf-8';
  const extraFlags = isMobi && headerLength >= 0xe4 && r0.length > 0xf3 ? h.getUint16(0xf2) : 0;
  const title = isMobi ? new TextDecoder(encoding).decode(r0.subarray(h.getUint32(84), h.getUint32(84) + h.getUint32(88))) : '';

  const parts = [];
  for (let i = 1; i <= textRecords && i < count; i++) {
    let rec = record(i);
    rec = rec.subarray(0, rec.length - trailingSize(rec, extraFlags));
    parts.push(compression === 2 ? palmDocDecompress(rec) : rec);
  }
  const html = new TextDecoder(encoding).decode(Uint8Array.from(parts.flatMap((p) => [...p])));
  const sections = html.split(/(?=<h[1-3][\s>])|<mbp:pagebreak\s*\/?>/i);
  const chapters = sections.map((s) => chapterFromXhtml(`<body>${s}</body>`)).filter((c) => c.paragraphs.length);
  return { title, chapters };
}
