<p align="center"><img src="media/hero.jpg" alt="The extension on a film with German subtitles: bilingual subtitles, the word lookup card, the toolbar and the supported languages" width="100%"></p>

# Language learning Chrome extension for Netflix, YouTube, Stremio and more

Learn a language from the films, series and videos you already watch.

This is a free, open-source Chrome/Edge extension. It adds bilingual subtitles, a word lookup card, colour-coded word states, spaced-repetition flashcards, quizzes, shadowing and a bilingual reader. It works on top of Stremio Web, YouTube, Netflix, Disney+, Prime Video, Max, course sites, and any web page.

- **No account and no server.** Everything runs in your browser. Your words and flashcards stay in the browser's storage.
- **No dependencies.** Plain JavaScript (ES modules). Node.js is only needed to assemble the extension folder and run the tests.
- **Bring your own key, if you want.** Google Translate works with no key. DeepL and Claude (Anthropic) are optional.

> Português: veja o [README.pt-BR.md](README.pt-BR.md).

---

## Contents

- [Quick start](#quick-start)
- [What you get](#what-you-get)
- [Supported sites](#supported-sites)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Translation and AI](#translation-and-ai)
- [Optional: Stremio addon for the native apps](#optional-stremio-addon-for-the-native-apps)
- [Optional: phoneme-level pronunciation scoring](#optional-phoneme-level-pronunciation-scoring)
- [Project structure](#project-structure)
- [Development](#development)
- [Privacy](#privacy)
- [License](#license)

---

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer and Chrome, Edge, Brave or another Chromium browser.

```bash
git clone <this repository>
cd <repository folder>
npm run build:extension
```

This writes the ready-to-load extension to `dist/extension/`. There is nothing to `npm install`.

1. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `dist/extension` folder.
3. Click the extension icon in the toolbar. Choose the language you are learning and the language you want translations in.
4. Open a video on YouTube, Netflix, Stremio Web or another [supported site](#supported-sites). The learning overlay appears on the player.

After you change the code, run `npm run build:extension` again and click ↻ on the extension card.

> **Stremio Web** (web.stremio.com) needs the Stremio desktop app running on the same computer, because the app provides the streaming server. Turn off Stremio's own subtitles while you use the overlay.

---

## What you get

### On the video player

| Feature | What it does |
|---|---|
| **Bilingual subtitles** | The original line and its translation, line by line or joined into whole sentences. |
| **Word card** | Hover a word for its translation, phonetics, Wiktionary definitions, pronunciation, grammar (dictionary form, gender, plural), links to Cambridge, Reverso, YouGlish and Google, and an AI explanation in context. |
| **Separable verbs** | In German and Dutch, *fängt … an* is shown as **anfangen**, checked against Wiktionary. |
| **Word states and i+1** | Every word is *new*, *learning*, *known* or *ignored*, based on your own flashcards. New words that are common enough to learn now are underlined. A chip shows how much of the episode you understand (for example *72% known · 18 to learn*). |
| **Prepare the episode** | Before you press play, it offers the few words you don't know yet that are said most often in this episode. |
| **Original audio** | Each saved word or line keeps the clip of the actor saying it. Your flashcards play that clip. |
| **Playback by what you know** | Show only the lines with a new word, or pause after every line or only after i+1 lines. On an i+1 pause, the translation stays blurred for a moment so you guess first. |
| **"Didn't catch that"** | Replays the line at 0.75× speed and notes the words you know in writing but missed by ear. They become listening cards. |
| **Episode quiz** | Up to 8 multiple-choice questions from the episode: meaning, fill the gap and listening. |
| **Shadowing and dictation** | Repeat the line aloud and get a word-by-word score, or type what you heard and get it corrected. |
| **Study tools** | Previous, repeat and next line, line loop, speed, subtitle size, position and sync, word-by-word highlight, phrasal-verb and idiom highlights, romanization for Japanese, Chinese and Korean, blurred or hidden translation, listening test. |
| **Side panel** | A clickable transcript, the episode's words worth studying, and an AI tab (summary, grammar, questions about the episode). |
| **Save and export** | Save lines, keep a "watch later" list that returns to the exact moment, and export the bilingual subtitles as SRT. |

### On any web page

- Select text and click the extension button that appears (or press `Alt+D`) to translate, look it up, hear it and save it.
- `Alt+T` translates the paragraph under the mouse.
- `Alt+E` (or the floating button) makes the whole page bilingual.
- Words you saved are highlighted on every page.

### Learning Center

- **Flashcards with FSRS-6 spaced repetition.** The scheduler is ported from the reference `py-fsrs` and is checked against its test values.
- **Review modes:** Words, Listening, Fill the gap, Say it, and Mixed. Saved sentences are reviewed in the same queue.
- **Rotating contexts:** when a saved word shows up again in another episode, that line is kept, so each review shows the word in a different scene.
- **Vocabulary book** with search and bulk actions, saved sentences, and a watch-later list.
- **Backup and restore** to a single `.json` file (API keys are never included). Import and export CSV.
- **Send to Anki** through the AnkiConnect add-on, with translation, context sentence, grammar note and original audio. This is optional: the extension's own flashcards don't need Anki.

### Bilingual reader and AI Talk

- The reader opens EPUB, DOCX, MOBI/AZW3 (without DRM), TXT, SRT, VTT and HTML. It has the same word card, translation per chapter and saving as the video overlay.
- AI Talk is a spoken conversation with Claude, in a scene (café, airport, job interview…) or about the episode you just watched. It corrects your sentences.

---

## Supported sites

| Site | Where the learning subtitles come from |
|---|---|
| Stremio Web (web.stremio.com, app.strem.io) | OpenSubtitles, through Stremio's subtitle addon |
| YouTube | The video's own caption tracks (manual first, then auto-generated), or YouTube's auto-translation |
| Netflix | The player manifest, requested as WebVTT |
| Disney+ | The HLS playlist's subtitle tracks |
| Prime Video | The `GetVodPlaybackResources` response (TTML) |
| Max | The DASH manifest |
| Udemy, bilibili, Vimeo | The subtitle list the player downloads |
| TED | Each language's `full.vtt` |
| edX | The video block's transcript URL |
| ZDF | The PTMD file of the video that is playing |
| Coursera, DeepLearning.AI and other HTML5 players | The video's `<track>` elements |

The extension only reads subtitles that the site's player already downloads, with your own session on that site.

**Notes**

- On DRM sites (Netflix, Disney+, Prime Video, Max) a page cannot read the video's sound. To keep the original audio for saved lines, click **Record** in the popup or press `Alt+Shift+A` once per tab. The extension then keeps the last 60 seconds of the tab's audio in memory and cuts the line when you save it.
- Open the video after you install or update the extension, because subtitle detection starts when the page loads.
- YouTube Shorts are not supported.

---

## Keyboard shortcuts

On the player, shortcuts use `Alt` + a key, so they don't clash with the site's own shortcuts. You can change all of them in **Learning Center → Settings**.

| Key | Action |
|---|---|
| `A` / `D` | Previous / next line |
| `S` | Repeat the line |
| `L` | Loop the line |
| `P` | Auto-pause: off · every line · i+1 lines |
| `N` | Show only lines with a new word |
| `H` | Pause on hover |
| `T` | Translation: visible, blurred or hidden |
| `V` (hold) | Peek at the hidden translation |
| `B` | Side panel |
| `W` | Word-by-word highlight |
| `K` | Save the line |
| `R` | Shadowing |
| `X` | Dictation |
| `G` | Grammar of the line (AI) |
| `Q` | Episode quiz |
| `M` | "Didn't catch that" |
| `[` / `]` | Speed |
| `=` / `-` | Subtitle size |
| `↑` / `↓` | Subtitle position |
| `,` / `.` | Subtitle sync |
| `C` | Show or hide the learning subtitles |

---

## Translation and AI

| Engine | Key | Used for |
|---|---|---|
| **Google Translate** (default) | None | Subtitles, words, pages |
| **DeepL** | Your DeepL API key | Subtitles and quick translations |
| **Claude** (Anthropic) | Your Anthropic API key | Context-aware subtitle translation, word explanations, line grammar, episode summary, AI Talk, kanji and pinyin readings |

Enter keys in the extension popup. The extension only sends them to DeepL or Anthropic (see [Privacy](#privacy) for how they are stored). If the chosen engine fails, subtitles fall back to Google.

Word frequencies for the word states come from [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (CC BY-SA 4.0), downloaded once per language.

---

## Optional: Stremio addon for the native apps

The Stremio desktop, TV and mobile apps don't allow browser extensions. For them there is a small Stremio addon that serves bilingual subtitle tracks.

```bash
npm start
```

1. Open `http://127.0.0.1:7000/configure`, choose your languages and click **Generate install link**.
2. Click **Copy addon URL**. In Stremio, go to **Addons**, paste the URL in the search box and click **Install**.
3. In the player, choose one of the addon's subtitle tracks:

| Track | Shows |
|---|---|
| Bilingual | Each line with its translation below |
| Bilingual · whole sentences | Broken sentences joined and translated whole |
| Saved words | The original, with your saved words highlighted and translated |

The addon keeps its own vocabulary on the server, separate from the extension's.

Stremio only accepts `http://` addons on `127.0.0.1`. To use the addon on a TV or phone, deploy it behind HTTPS.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `7000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` to expose it) |
| `DATA_DIR` | `./data` | Where vocabulary files are stored |
| `SUBTITLE_ADDONS` | `https://opensubtitles-v3.strem.io` | Subtitle addons to read from |
| `ALLOWED_ORIGINS` | (empty) | Extra browser origins allowed to call the addon, comma-separated. Stremio's web apps and the addon's own pages are always allowed; other websites get `403`. |

---

## Optional: phoneme-level pronunciation scoring

By default, shadowing scores you with the browser's speech recognition. For a score per sound, with accuracy, fluency and prosody, run [OpenPronounce](https://github.com/OpenPronounce/OpenPronounce) locally through the small server in `tools/`:

```bash
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install "openpronounce[app]"
python tools/pronounce_server.py
```

It also needs `ffmpeg`, and `espeak-ng` for languages other than English (on Windows: `winget install eSpeak-NG.eSpeak-NG`). Then, in the extension popup, set **Pronunciation scoring** to **OpenPronounce** at `http://localhost:8000` and click **Test connection**.

The server only loads the multilingual phone model (about 1.2 GB, downloaded on first use). Add `--with-transcription` to also load a speech-recognition model for the language. Supported languages: English, French, Spanish, German, Italian, Portuguese and Dutch.

---

## Project structure

```
.
├── extension/            Chrome/Edge extension (Manifest V3): pages, content scripts, overlay
│   ├── manifest.json
│   ├── build.js          Assembles dist/extension (copies src/ logic into lib/)
│   ├── background.js     Service worker: translation, storage, tab audio capture
│   ├── overlay/          The learning overlay shared by every video site
│   ├── youtube-*.js      YouTube: page-world script (player, caption token) + overlay host
│   ├── sites-*.js        Netflix, Disney+, Prime Video, Max, course sites: manifest readers + overlay host
│   ├── page.js           Page helper on any website (selection, bilingual page, highlights)
│   ├── popup.*           Toolbar popup: languages, engines, keys, recording
│   ├── learn.*           Learning Center: flashcards, vocabulary book, settings
│   ├── reader.*          Bilingual reader (EPUB, DOCX, MOBI…)
│   └── talk.*            AI Talk
├── src/                  Shared logic (runs in the extension and in the addon server)
│   ├── srt.js, ttml.js, captions.js     Subtitle parsing (SRT, WebVTT, TTML, JSON)
│   ├── pipeline.js, sentences.js        Bilingual subtitle pipeline, whole-sentence mode
│   ├── translators/google.js, ai.js     Translation engines (Google, DeepL, Claude)
│   ├── srs.js, cards.js                 FSRS-6 scheduler, card types
│   ├── word-states.js, episode-words.js Word states, i+1, episode vocabulary
│   ├── dictionary.js, grammar.js        Wiktionary definitions and grammar
│   ├── youtube.js, sites.js, streams.js Site detection and subtitle-track discovery
│   ├── quiz.js, answer-check.js         Quiz, dictation and shadowing checks
│   ├── anki.js, backup.js               AnkiConnect export, backup/restore
│   └── server.js, app.js, config.js     The optional Stremio addon server
├── public/               Addon web pages (configure, learning player) and dev mock pages
├── test/                 Unit tests (node:test), all against fake services
├── tools/
│   └── pronounce_server.py   Optional local OpenPronounce server (AGPL-3.0)
└── dist/                 Build output (not committed)
```

**How a video site is supported.** Each site needs two pieces:

1. A script in the page's own JavaScript world (`youtube-main.js`, `sites-main.js`) that finds the subtitle tracks the player downloads.
2. A host script (`youtube-host.js`, `sites-host.js`) that connects those tracks to the shared overlay in `extension/overlay/overlay-core.js`.

`src/sites.js` says which site and which video a page is. `src/streams.js` parses each site's manifest. To add a site, start there, and add a fixture-based test in `test/streams.test.js`.

---

## Development

```bash
npm test                  # 180+ unit tests, no network
npm run build:extension   # rebuild dist/extension
npm start                 # optional addon server + dev pages on http://127.0.0.1:7000
```

There are no npm dependencies. Tests use Node's built-in `node:test` runner and fake HTTP services.

**Try the overlay without a real site.** With `npm start` running:

- `/mock-stremio.html?cfg=<cfg>` imitates the Stremio Web player with the overlay.
- `/mock-page.html` tests the page helper.

**Parity checks.** Stremio Web is the reference implementation. Every site adapter must pass the same 22 checks (subtitles, translation, original audio, tooltip, saving, navigation, loop, speed, transcript, dictation and more). On `/mock-stremio.html`, run this in the console:

```js
await (0, eval)(await (await fetch('/dev-parity.js')).text())
```

On YouTube (which requires Trusted Types), start the server with that site allowed (`ALLOWED_ORIGINS=https://www.youtube.com npm start`), then load the dev overlay first:

```js
const p = trustedTypes.createPolicy('sll-dev', { createScript: (s) => s });
const load = async (f) => (0, eval)(p.createScript(await (await fetch('http://localhost:7000/' + f)).text()));
await load('dev-youtube.js');   // wait for the subtitles to appear
await load('dev-parity.js');
```

On other sites, use `dev-sites.js` instead of `dev-youtube.js`. The result lists `PASS` or `FAIL` for each check.

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

## Privacy

- Your vocabulary, flashcards and recorded clips are stored only in your browser (`chrome.storage.local`).
- Settings, including any API keys, are stored in `chrome.storage.sync`. If Chrome Sync is on, Chrome syncs them across your signed-in browsers.
- Subtitle text and the words you look up are sent to the translation engine you choose (Google by default) and to Wiktionary for definitions.
- If you add a DeepL or Anthropic key, text is sent to that service with your key. Keys are excluded from backup files.
- Tab audio recording is opt-in, per tab, kept in memory (last 60 seconds) and only saved when you save a line.
- There is no analytics or telemetry.

---

## License

[MIT](LICENSE), except `tools/pronounce_server.py`, which uses OpenPronounce and is licensed **AGPL-3.0-or-later**. The extension does not include OpenPronounce. It only talks to a server that you run yourself.

This project is not affiliated with Stremio, YouTube, Netflix, Disney+, Amazon, Max, Anthropic, DeepL, Google or any other service it works with. All trademarks belong to their owners.
