// Builds the standalone Chrome extension into dist/extension (load it unpacked in chrome://extensions).
// The subtitle, translation, flashcard and vocabulary logic is the same code the server uses (src/),
// copied into the extension's lib/ folder.
// Also writes public/dev-overlay.js: the same overlay wired to the local server, for public/mock-stremio.html.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const out = path.join(root, 'dist', 'extension');
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
const iife = (body) => `(() => {\n${body}\n})();\n`;

const SHARED = [
  'srt.js', 'sentences.js', 'pipeline.js', 'srs.js', 'languages.js', 'cache.js', 'vocab-book.js', 'episode-words.js',
  'dictionary.js', 'ai.js', 'epub.js', 'answer-check.js', 'romanize.js', 'phrases.js', 'pronounce.js', 'media-title.js', 'anki.js', 'grammar.js', 'audio-clip.js', 'cards.js', 'backup.js', 'shortcuts.js', 'word-states.js', 'youtube.js', 'ttml.js', 'captions.js', 'net.js', 'translators/google.js',
];
const PAGES = [
  'manifest.json', 'background.js', 'call.js', 'theme.js', 'ui.css', 'page.js',
  'popup.html', 'popup.js', 'learn.html', 'learn.js', 'reader.html', 'reader.js', 'talk.html', 'talk.js', 'offscreen.html', 'offscreen.js', 'youtube-main.js',
];

// Empty the folder rather than deleting it: on Windows a folder that is open (Explorer, a shell)
// cannot be removed, and Chrome keeps pointing at the same unpacked-extension path.
fs.mkdirSync(out, { recursive: true });
for (const entry of fs.readdirSync(out)) fs.rmSync(path.join(out, entry), { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'lib', 'translators'), { recursive: true });
for (const f of SHARED) fs.copyFileSync(path.join(root, 'src', f), path.join(out, 'lib', f));
for (const f of PAGES) fs.copyFileSync(path.join(here, f), path.join(out, f));

const strip = (src) => src.replace(/^export /gm, '');
const overlay = [
  strip(read('overlay/stremio-web.js')),
  strip(fs.readFileSync(path.join(root, 'src', 'answer-check.js'), 'utf8')),
  strip(fs.readFileSync(path.join(root, 'src', 'phrases.js'), 'utf8')),
  strip(fs.readFileSync(path.join(root, 'src', 'audio-clip.js'), 'utf8')),
  strip(fs.readFileSync(path.join(root, 'src', 'shortcuts.js'), 'utf8')),
  strip(fs.readFileSync(path.join(root, 'src', 'word-states.js'), 'utf8')),
  strip(fs.readFileSync(path.join(root, 'src', 'quiz.js'), 'utf8')),
  read('overlay/overlay-core.js'),
].join('\n');
fs.writeFileSync(path.join(out, 'content.js'), iife(`${overlay}\n${read('bridge.js')}\n${read('content-host.js')}`));
const youtube = strip(fs.readFileSync(path.join(root, 'src', 'youtube.js'), 'utf8'));
fs.writeFileSync(path.join(out, 'youtube.js'), iife(`${overlay}\n${youtube}\n${read('bridge.js')}\n${read('youtube-host.js')}\n${read('youtube-start.js')}`));
fs.writeFileSync(path.join(root, 'public', 'dev-overlay.js'), iife(`${overlay}\n${strip(fs.readFileSync(path.join(root, 'src', 'grammar.js'), 'utf8'))}\n${read('overlay/dev-host.js')}`));
fs.copyFileSync(path.join(here, 'page.js'), path.join(root, 'public', 'dev-page.js')); // for public/mock-page.html
// public/dev-youtube.js: the overlay on youtube.com against the local server (inject it from the DevTools console,
// see README "Desenvolvimento"). It includes the page-world part, which the extension loads as its own script.
const grammarDev = strip(fs.readFileSync(path.join(root, 'src', 'grammar.js'), 'utf8'));
fs.writeFileSync(
  path.join(root, 'public', 'dev-youtube.js'),
  `${read('youtube-main.js')}\n${iife(`${overlay}\n${grammarDev}\n${youtube}\n${read('youtube-host.js')}\n${read('overlay/dev-youtube.js')}\n${read('overlay/dev-host.js')}`)}`,
);

// Streaming and course sites: sites-main.js (page world, with the manifest readers of src/streams.js) and sites.js.
const sitesMain = iife(`${strip(fs.readFileSync(path.join(root, 'src', 'streams.js'), 'utf8'))}\n${read('sites-main.js')}`);
const sites = strip(fs.readFileSync(path.join(root, 'src', 'sites.js'), 'utf8'));
fs.writeFileSync(path.join(out, 'sites-main.js'), sitesMain);
// Dev: the page-world part alone, to load before the site's own scripts (the extension runs it at document_start).
fs.writeFileSync(path.join(root, 'public', 'dev-sites-main.js'), sitesMain);
fs.writeFileSync(path.join(out, 'sites.js'), iife(`${overlay}\n${sites}\n${read('bridge.js')}\n${read('sites-host.js')}\n${read('sites-start.js')}`));
// public/dev-sites.js: the same on those sites against the local server (like dev-youtube.js).
fs.writeFileSync(
  path.join(root, 'public', 'dev-sites.js'),
  `${sitesMain}\n${iife(`${overlay}\n${grammarDev}\n${sites}\n${read('sites-host.js')}\n${read('overlay/dev-sites.js')}\n${read('overlay/dev-host.js')}`)}`,
);

console.log(`Built ${path.relative(root, out)} (load unpacked in chrome://extensions)`);
