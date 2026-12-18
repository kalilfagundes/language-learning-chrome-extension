import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zip } from './helpers/zip.js';
import { readEpub, readDocx, readMobi, textToParagraphs } from '../src/epub.js';

const EPUB = zip({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
  'OEBPS/content.opf': `<package><metadata><dc:title>Rita Hayworth and Shawshank</dc:title></metadata>
    <manifest><item id="c2" href="text/ch2.xhtml"/><item id="c1" href="text/ch1.xhtml"/></manifest>
    <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
  'OEBPS/text/ch1.xhtml': '<html><body><h1>Spring</h1><p>There&#8217;s a guy like me in every prison.</p><p>I&apos;m the guy.</p></body></html>',
  'OEBPS/text/ch2.xhtml': '<html><body><h2>Summer</h2><p>Andy came in 1948.</p></body></html>',
});

test('reads an EPUB book into chapters of paragraphs, in reading order', async () => {
  const book = await readEpub(EPUB);
  assert.equal(book.title, 'Rita Hayworth and Shawshank');
  assert.deepEqual(book.chapters, [
    { title: 'Spring', paragraphs: ['There’s a guy like me in every prison.', "I'm the guy."] },
    { title: 'Summer', paragraphs: ['Andy came in 1948.'] },
  ]);
});

test('plain text splits into paragraphs on blank lines', () => {
  assert.deepEqual(textToParagraphs('First line\ncontinues.\n\n\nSecond.\r\n\r\nThird.'), ['First line continues.', 'Second.', 'Third.']);
});

test('reads a Word document (.docx), starting a new chapter at each heading', async () => {
  const p = (text, style) =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const docx = zip({
    '[Content_Types].xml': '<Types/>',
    'docProps/core.xml': '<cp:coreProperties><dc:title>My Notes</dc:title></cp:coreProperties>',
    'word/document.xml':
      '<w:document><w:body>' +
      p('Intro text.') +
      p('Chapter A', 'Heading1') +
      '<w:p><w:r><w:t xml:space="preserve">Split </w:t></w:r><w:r><w:t>run &amp; joined.</w:t></w:r></w:p>' +
      p('Chapter B', 'Heading1') +
      p('Last line.') +
      '</w:body></w:document>',
  });
  const book = await readDocx(docx);
  assert.equal(book.title, 'My Notes');
  assert.deepEqual(book.chapters, [
    { title: '', paragraphs: ['Intro text.'] },
    { title: 'Chapter A', paragraphs: ['Split run & joined.'] },
    { title: 'Chapter B', paragraphs: ['Last line.'] },
  ]);
});

// Minimal MOBI (PalmDB) writer: record 0 = PalmDOC + MOBI headers, then text records.
function mobi({ title, compression, records }) {
  const name = Buffer.from(title);
  const rec0 = Buffer.alloc(16 + 232 + name.length);
  rec0.writeUInt16BE(compression, 0);
  rec0.writeUInt32BE(records.reduce((n, r) => n + r.length, 0), 4);
  rec0.writeUInt16BE(records.length, 8);
  rec0.writeUInt16BE(4096, 10);
  rec0.write('MOBI', 16);
  rec0.writeUInt32BE(232, 20); // MOBI header length
  rec0.writeUInt32BE(65001, 28); // UTF-8
  rec0.writeUInt32BE(16 + 232, 84); // full name offset
  rec0.writeUInt32BE(name.length, 88);
  name.copy(rec0, 16 + 232);
  const all = [rec0, ...records];
  const header = Buffer.alloc(78 + all.length * 8 + 2);
  header.write('Book', 0);
  header.write('BOOKMOBI', 60);
  header.writeUInt16BE(all.length, 76);
  let offset = header.length;
  all.forEach((r, i) => {
    header.writeUInt32BE(offset, 78 + i * 8);
    offset += r.length;
  });
  return new Uint8Array(Buffer.concat([header, ...all]));
}

test('reads a DRM-free Kindle book (.mobi / .azw3), plain or PalmDOC-compressed', async () => {
  const html = '<html><body><h2>One</h2><p>Hope is a good thing.</p><p>Maybe the best.</p></body></html>';
  const plain = await readMobi(mobi({ title: 'Plain Book', compression: 1, records: [Buffer.from(html)] }));
  assert.equal(plain.title, 'Plain Book');
  assert.deepEqual(plain.chapters, [{ title: 'One', paragraphs: ['Hope is a good thing.', 'Maybe the best.'] }]);

  // PalmDOC: 0xC0+ = space + char, 0x80–0xBF = back-reference (distance << 3 | length − 3), else literal.
  // "<p>ab ab ab</p>" → "<p>ab" + [space+'a'] + 'b' + back-ref(distance 3, length 3) + "</p>"
  const ref = 0x8000 | (3 << 3) | (3 - 3);
  const spaceThenA = 'a'.charCodeAt(0) ^ 0x80; // 0xE1
  const packed = Buffer.from([...Buffer.from('<p>ab'), spaceThenA, ...Buffer.from('b'), ref >> 8, ref & 0xff, ...Buffer.from('</p>')]);
  const compressed = await readMobi(mobi({ title: 'Packed', compression: 2, records: [packed] }));
  assert.deepEqual(compressed.chapters[0].paragraphs, ['ab ab ab']);
});
