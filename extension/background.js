// Extension service worker: everything the overlay, the web-page helper, the Learning Center and the
// reader need, with no server. Subtitles come from Stremio's OpenSubtitles v3 addon; translation from
// Google (free) or, with the learner's own keys, DeepL or Claude; the vocabulary lives in chrome.storage.
import { buildTranscript, buildLearningSubtitle } from './lib/pipeline.js';
import { createGoogleTranslator, createGoogleSpeech } from './lib/translators/google.js';
import { cachedTranslator } from './lib/cache.js';
import { LANGUAGES, matchesLanguage, translatorCode } from './lib/languages.js';
import { wordKey, saveWord, addContexts, removeWord, reviewWord, reviewSentence, toCsv, parseCsv, importWords, saveSentence, fillTranslations } from './lib/vocab-book.js';
import { episodeWords } from './lib/episode-words.js';
import { lookUp, externalDictionaries } from './lib/dictionary.js';
import { createClaude, createDeepL, CLAUDE_MODELS } from './lib/ai.js';
import { romanize } from './lib/romanize.js';
import { buildAnkiNotes, createAnkiConnect } from './lib/anki.js';
import { grammarLookup, separableLookup } from './lib/grammar.js';
import { buildBackup, mergeBackup } from './lib/backup.js';
import { createOpenPronounce, pronunciationLang, PRONOUNCE_LANGS } from './lib/pronounce.js';
import { formatMediaTitle } from './lib/media-title.js';
import { captionCues, isPageSource } from './lib/captions.js';
import { serializeSrt } from './lib/srt.js';
import { fetchRetry } from './lib/net.js';
import { frequencyUrl, frequencyCode, parseFrequency, DEFAULT_RECOMMEND_TOP, DEFAULT_KNOWN_TOP, noteEarGaps } from './lib/word-states.js';

const CINEMETA = 'https://v3-cinemeta.strem.io';

const SUBTITLE_ADDON = 'https://opensubtitles-v3.strem.io';
const DEFAULTS = {
  learn: 'eng',
  native: 'por',
  translationFirst: false,
  engine: 'google', // google | deepl | claude (subtitle translation)
  deeplKey: '',
  anthropicKey: '',
  claudeModel: CLAUDE_MODELS[0],
  highlightPages: true, // highlight saved words on web pages
  selectTranslate: true, // show the translate button when text is selected on web pages
  floatingButton: true, // round 🎓 button on web pages that toggles the bilingual page
  showRomanization: true, // pronunciation line for Japanese, Chinese and Korean subtitles
  showPhrases: true, // underline phrasal verbs and idioms (English)
  wordColors: true, // word states in the subtitles: i+1 words underlined, known plain, ignored faded
  theme: 'system', // dark | light | system (extension pages)
  accent: 'amber', // amber | blue | green | pink | violet
  pronounceEngine: 'browser', // browser (speech recognition) | openpronounce (local server, phoneme-level scores)
  openPronounceUrl: 'http://localhost:8000',
  ankiDeck: '', // empty: "Stremio::<language you learn>"
  ankiUrl: 'http://127.0.0.1:8765',
};
const ROMANIZED = new Set(['ja', 'zh', 'ko']);
const MAX_SOURCES = 6;

const google = cachedTranslator(createGoogleTranslator());
const speech = createGoogleSpeech();
const languageName = (code) => LANGUAGES.find((l) => l.code === code)?.name || code;

async function settings() {
  const { settings: saved } = await chrome.storage.sync.get('settings');
  const s = { ...DEFAULTS, ...saved };
  const learnIso = translatorCode(s.learn);
  const pronounceLang = pronunciationLang(learnIso);
  return {
    ...s,
    learnIso,
    nativeIso: translatorCode(s.native),
    learnName: languageName(s.learn),
    nativeName: languageName(s.native),
    pronounceLang,
    pronounceEnabled: s.pronounceEngine === 'openpronounce' && Boolean(pronounceLang),
  };
}

/** Batch translator from the learned language into the learner's language (for saved words and sentences). */
async function learnedToNative() {
  const s = await settings();
  const translate = await quickTranslator(s);
  return (texts) => translate(texts, s.learnIso, s.nativeIso);
}

/** Short texts (hover, selections, web pages): Google, or DeepL when the learner has a key. */
async function quickTranslator(s) {
  if (s.deeplKey) {
    const deepl = cachedTranslator(createDeepL({ apiKey: s.deeplKey }));
    return (texts, from, to) => deepl(texts, from, to).catch(() => google(texts, from, to));
  }
  return google;
}

/** Whole subtitle files: the engine chosen in settings, falling back to Google if it fails. */
async function subtitleTranslator(s) {
  if (s.engine === 'claude' && s.anthropicKey) {
    const claude = createClaude({ apiKey: s.anthropicKey, model: s.claudeModel });
    return (texts) => claude.translateLines(texts, s.learnName, s.nativeName).catch((err) => {
      console.warn('Claude translation failed, using Google', err);
      return google(texts, s.learnIso, s.nativeIso);
    });
  }
  if (s.engine === 'deepl' && s.deeplKey) {
    const deepl = createDeepL({ apiKey: s.deeplKey });
    return (texts) => deepl(texts, s.learnIso, s.nativeIso).catch(() => google(texts, s.learnIso, s.nativeIso));
  }
  return (texts) => google(texts, s.learnIso, s.nativeIso);
}

function claudeFor(s) {
  if (!s.anthropicKey) throw new Error('Add your Claude API key in the extension settings to use AI explanations.');
  return createClaude({ apiKey: s.anthropicKey, model: s.claudeModel });
}

const local = async (key, fallback) => (await chrome.storage.local.get(key))[key] ?? fallback;
// Every read-modify-write of the saved lists runs one at a time, so two saves (or a save during a review) never
// overwrite each other.
let writeChain = Promise.resolve();
const locked = (fn) => {
  const run = writeChain.then(fn, fn);
  writeChain = run.catch(() => {});
  return run;
};
const getVocab = () => local('vocab', []);
const setVocab = (vocab) => chrome.storage.local.set({ vocab });
const getSentences = () => local('sentences', []);
// Word states (src/word-states.js): the learner's marks (word → 'known' | 'ignored') and, per language, how many of
// its most common words they know and how far down the list recommendations go.
const getMarks = () => local('wordMarks', {});
const getEar = () => local('earGaps', {}); // words known on paper but missed by ear: { word: { n, last, line, source } }
const getLevels = () => local('wordLevels', {});
const levelsFor = (levels, iso) => ({ knownTop: DEFAULT_KNOWN_TOP, recommendTop: DEFAULT_RECOMMEND_TOP, ...levels[frequencyCode(iso)] });

/** The language's 50,000 most common words (in subtitles), most common first; fetched once, then kept. */
async function frequencyWords(iso) {
  const code = frequencyCode(iso);
  const url = frequencyUrl(iso);
  if (!url) return '';
  const key = `freq|${code}`;
  const kept = await local(key, null);
  if (kept) return kept;
  try {
    const res = await fetchRetry(url, {}, { timeoutMs: 20000 });
    if (!res.ok) return '';
    const words = parseFrequency(await res.text()).join('\n');
    await chrome.storage.local.set({ [key]: words });
    return words;
  } catch {
    return '';
  }
}
const setSentences = (sentences) => chrome.storage.local.set({ sentences });

async function download(url) {
  // Captions of YouTube and streaming sites can only be fetched by their page (session, player token): the page
  // sends them with the first transcript request and every later use (word list, AI, export) reads that copy.
  if (isPageSource(url)) {
    const raw = await local(`pagecaptions|${url}`, null);
    if (!raw) throw new Error('Open this video in its player again to load its subtitles');
    return raw;
  }
  const res = await fetchRetry(url);
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  return res.text();
}

/** Translated cues for a subtitle file, cached in storage so a film is only translated once per engine. */
async function transcript(src, mode) {
  const s = await settings();
  const wantRoman = s.showRomanization && ROMANIZED.has(s.learnIso.split('-')[0]);
  const key = `transcript|${s.engine}|${s.learn}|${s.native}|${mode}|${wantRoman ? 'r' : ''}|${src}`;
  const cached = await local(key, null);
  if (cached) return cached;
  const cues = await buildTranscript(await download(src), { mode, translate: await subtitleTranslator(s) });
  if (wantRoman) await addRomanization(cues, s);
  await chrome.storage.local.set({ [key]: cues });
  return cues;
}

/** Pronunciation line: Claude when the learner has a key (pinyin, kanji readings), else local rules. */
async function addRomanization(cues, s) {
  let lines = null;
  if (s.anthropicKey) {
    try {
      lines = await createClaude({ apiKey: s.anthropicKey, model: s.claudeModel }).romanizeLines(cues.map((c) => c.text), s.learnName);
    } catch (err) {
      console.warn('Claude romanization failed, using local rules', err);
    }
  }
  cues.forEach((c, i) => {
    const r = lines?.[i] ?? romanize(c.text, s.learnIso);
    if (r && r !== c.text) c.roman = r;
  });
}

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ----- tab audio (original-audio clips for cross-origin streams) -----
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length) return;
  await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['USER_MEDIA'], justification: 'Record the Stremio tab sound so saved subtitle lines keep their original audio.' });
}
async function toOffscreen(type, payload = {}) {
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type, ...payload });
  if (!res?.ok) throw new Error(res?.error || 'offscreen document did not answer');
  return res.data;
}
/** Needs the extension to have been invoked on the tab (popup opened, or the keyboard shortcut). */
async function startTabAudio(tabId, streamId) {
  const id = streamId || (await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }));
  await toOffscreen('offscreen-start', { streamId: id, tabId });
  chrome.tabs.sendMessage(tabId, { type: 'sll-audio', recording: true }).catch(() => {});
  return true;
}
chrome.commands?.onCommand.addListener((command, tab) => {
  if (command === 'record-audio' && tab?.id) startTabAudio(tab.id).catch((err) => console.warn('[Language Learning] tab audio:', err.message));
});

// Original-audio clips are kept apart from the word lists (they are big): `audio|<id>` in storage.local.
async function storeAudio(item) {
  const { audio, ...rest } = item;
  if (!audio) return rest;
  const audioId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await chrome.storage.local.set({ [`audio|${audioId}`]: audio });
  return { ...rest, audioId };
}
/** Fills in a missing translation; when the translator is unreachable the item is saved without one (repairTranslations adds it later). */
async function withTranslation(item) {
  try {
    return (await fillTranslations([item], await learnedToNative())).items[0];
  } catch (err) {
    console.warn('Saving without a translation:', err);
    return item;
  }
}

async function dropAudio(items) {
  const keys = items.filter((x) => x.audioId).map((x) => `audio|${x.audioId}`);
  if (keys.length) await chrome.storage.local.remove(keys);
}

const handlers = {
  settings: () => settings(),
  async saveSettings({ settings: patch }) {
    const { settings: saved } = await chrome.storage.sync.get('settings');
    await chrome.storage.sync.set({ settings: { ...DEFAULTS, ...saved, ...patch } });
    return settings();
  },
  languages: async () => LANGUAGES,
  claudeModels: async () => CLAUDE_MODELS,

  // ----- subtitles -----
  /** "Film (1994)" or "Series · S01E02 · Episode", from Stremio's Cinemeta catalogue (cached for a week). */
  async mediaTitle({ contentType: type, id, videoId }) {
    const key = `meta|${type}|${id}`;
    let entry = await local(key, null);
    if (!entry || Date.now() - entry.at > 7 * 86400000) {
      const res = await fetchRetry(`${CINEMETA}/meta/${type}/${encodeURIComponent(id)}.json`);
      if (!res.ok) throw new Error(`Cinemeta HTTP ${res.status}`);
      const meta = (await res.json())?.meta || null;
      // Keep only what the title needs, so the cache stays small.
      const slim = meta && { name: meta.name, year: meta.year, releaseInfo: meta.releaseInfo, videos: (meta.videos || []).map(({ id: vid, season, episode, name, title }) => ({ id: vid, season, episode, name, title })) };
      entry = { at: Date.now(), meta: slim };
      await chrome.storage.local.set({ [key]: entry });
    }
    return formatMediaTitle(entry.meta, videoId || id);
  },

  async sources({ contentType: type, id }) {
    const s = await settings();
    const res = await fetchRetry(`${SUBTITLE_ADDON}/subtitles/${type}/${encodeURIComponent(id).replace(/%3A/gi, ':')}.json`);
    if (!res.ok) throw new Error(`OpenSubtitles HTTP ${res.status}`);
    const list = await res.json();
    return (list.subtitles || [])
      .filter((x) => x?.url && matchesLanguage(x.lang, s.learn))
      .slice(0, MAX_SOURCES)
      .map(({ id: sid, url, lang }) => ({ id: sid, url, lang }));
  },
  async transcript({ src, mode, raw, format }) {
    if (raw && isPageSource(src)) {
      const cues = captionCues(raw, format || undefined);
      if (!cues.length) throw new Error('This subtitle track is empty');
      const file = serializeSrt(cues);
      const before = await local(`pagecaptions|${src}`, null);
      // Another file under the same source id (a site that reuses ids across episodes): its translations are stale.
      if (before != null && before !== file) {
        // The AI summary was written from the old file too.
        const stale = Object.keys(await chrome.storage.local.get(null)).filter((k) => /^(transcript|summary)\|/.test(k) && k.endsWith(`|${src}`));
        if (stale.length) await chrome.storage.local.remove(stale);
      }
      await chrome.storage.local.set({ [`pagecaptions|${src}`]: file });
    }
    return transcript(src, mode === 'sentences' ? 'sentences' : 'dual');
  },
  async exportSrt({ src, mode }) {
    const cues = await transcript(src, mode === 'sentences' ? 'sentences' : 'dual');
    const s = await settings();
    const byText = new Map(cues.map((c) => [c.text, c.translation]));
    return buildLearningSubtitle(await download(src), {
      mode: mode === 'sentences' ? 'sentences' : 'dual',
      translate: async (texts) => texts.map((t) => byText.get(t) ?? ''),
      vocabulary: await getVocab(),
      translationFirst: s.translationFirst,
    });
  },
  async episodeWords({ src }) {
    const s = await settings();
    const cues = await transcript(src, 'dual');
    const saved = new Set((await getVocab()).map((w) => w.word));
    const list = episodeWords(cues, { lang: s.learnIso, saved, limit: 150 });
    const translations = await (await quickTranslator(s))(list.map((w) => w.word), s.learnIso, s.nativeIso);
    return list.map((w, i) => ({ ...w, translation: translations[i] }));
  },

  // ----- lookups -----
  async translate({ q, from }) {
    const s = await settings();
    const [translation] = await (await quickTranslator(s))([String(q).slice(0, 1000)], from || s.learnIso, s.nativeIso);
    return translation;
  },
  async translateMany({ texts, from }) {
    const s = await settings();
    // Callers send at most 40 paragraphs at a time; anything larger is not ours and would spend the learner's DeepL quota.
    if (!Array.isArray(texts) || texts.length > 50) throw new Error('Too many texts to translate at once');
    return (await quickTranslator(s))(texts.map((t) => String(t).slice(0, 5000)), from || 'auto', s.nativeIso);
  },
  /** Dictionary form, gender/article and plural (Wiktionary), cached for a month. */
  async grammar({ word, sentence = '' }) {
    const s = await settings();
    const MONTH = 30 * 86400000;
    const cachedLookup = async (key, lookup) => {
      const cached = await local(key, null);
      if (cached && Date.now() - cached.at < MONTH) return cached.info;
      const info = await lookup();
      await chrome.storage.local.set({ [key]: { info, at: Date.now() } });
      return info;
    };
    const info = await cachedLookup(`grammar|${s.learnIso}|${word}`, () => grammarLookup(word, s.learnIso));
    // Separable verbs depend on the sentence (German, Dutch): "fängt … an" → anfangen.
    const separable = sentence ? await cachedLookup(`separable|${s.learnIso}|${word}|${sentence}`, () => separableLookup(sentence, word, s.learnIso)) : null;
    return info || separable ? { lemma: null, gender: '', genderLabel: '', article: '', plural: '', ...info, separable } : null;
  },
  async define({ word }) {
    const s = await settings();
    const entry = await lookUp(word, s.learnIso);
    return { ...entry, links: externalDictionaries(word, s.learnIso, s.nativeIso) };
  },
  // ----- pronunciation assessment (OpenPronounce, local server) -----
  async pronounce({ audio, mime, text }) {
    const s = await settings();
    if (!s.pronounceLang) throw new Error('OpenPronounce does not support this language yet');
    const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
    return createOpenPronounce({ baseUrl: s.openPronounceUrl }).assess(new Blob([bytes], { type: mime || 'audio/webm' }), text, s.pronounceLang);
  },
  pronounceLanguages: async () => PRONOUNCE_LANGS,
  async pronounceHealth({ url }) {
    return createOpenPronounce({ baseUrl: url || (await settings()).openPronounceUrl }).health();
  },

  async tts({ text, lang }) {
    const s = await settings();
    const l = lang || s.learnIso;
    const bytes = await speech(String(text).slice(0, 200), l === 'iw' ? 'he' : l);
    return `data:audio/mpeg;base64,${toBase64(bytes)}`;
  },

  // ----- AI (Claude, learner's key) -----
  async aiExplain({ word, sentence }) {
    const s = await settings();
    return claudeFor(s).explainWord(word, sentence || word, s.learnName, s.nativeName);
  },
  async aiGrammar({ sentence }) {
    const s = await settings();
    return claudeFor(s).grammar(sentence, s.learnName, s.nativeName);
  },
  async aiAsk({ question, src }) {
    const s = await settings();
    const claude = claudeFor(s); // checks the key before downloading anything
    const cues = await transcript(src, 'sentences');
    return claude.ask(question, cues.map((c) => c.text).join('\n'), s.learnName, s.nativeName);
  },
  async aiTalk({ scene, history, level }) {
    const s = await settings();
    return claudeFor(s).talk({ scene, history, level, learn: s.learnName, native: s.nativeName });
  },
  async episodeText({ src }) {
    const cues = await transcript(src, 'sentences');
    return cues.map((c) => c.text).join('\n').slice(0, 12000);
  },
  async aiSummary({ src }) {
    const s = await settings();
    const key = `summary|${s.native}|${src}`;
    const cached = await local(key, null);
    if (cached) return cached;
    const claude = claudeFor(s);
    const cues = await transcript(src, 'sentences');
    const summary = await claude.summarize(cues.map((c) => c.text).join('\n'), s.learnName, s.nativeName);
    await chrome.storage.local.set({ [key]: summary });
    return summary;
  },

  // ----- backup -----
  /** Everything as one JSON file (API keys left out). */
  async backup() {
    const all = await chrome.storage.local.get(null);
    const audio = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('audio|')).map(([k, v]) => [k.slice(6), v]));
    const { settings: saved } = await chrome.storage.sync.get('settings');
    return JSON.stringify(buildBackup({ vocab: all.vocab || [], sentences: all.sentences || [], watchLater: all.watchLater || [], settings: saved || {}, audio, wordMarks: all.wordMarks || {}, wordLevels: all.wordLevels || {}, earGaps: all.earGaps || {} }));
  },
  async restore({ text }) {
    let backup;
    try {
      backup = JSON.parse(text);
    } catch {
      throw new Error('This file is not a backup of Language Learning for Stremio.');
    }
    return locked(async () => {
      const { settings: saved } = await chrome.storage.sync.get('settings');
      const current = { vocab: await getVocab(), sentences: await getSentences(), watchLater: await local('watchLater', []), settings: saved || {}, wordMarks: await getMarks(), wordLevels: await getLevels(), earGaps: await getEar() };
      const merged = mergeBackup(current, backup, DEFAULTS);
      const audio = Object.fromEntries(Object.entries(merged.audio).map(([id, b64]) => [`audio|${id}`, b64]));
      await chrome.storage.local.set({ vocab: merged.vocab, sentences: merged.sentences, watchLater: merged.watchLater, wordMarks: merged.wordMarks, wordLevels: merged.wordLevels, earGaps: merged.earGaps, ...audio });
      await chrome.storage.sync.set({ settings: { ...DEFAULTS, ...merged.settings } });
      return merged.added;
    });
  },

  // ----- tab audio -----
  startTabAudio: ({ tabId, streamId }) => startTabAudio(tabId, streamId),
  async stopTabAudio({ tabId }) {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (contexts.length) await toOffscreen('offscreen-stop');
    if (tabId) chrome.tabs.sendMessage(tabId, { type: 'sll-audio', recording: false }).catch(() => {});
    return true;
  },
  async tabAudioStatus({ tabId }) {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (!contexts.length) return false;
    return (await toOffscreen('offscreen-status')).tabId === tabId;
  },
  /** Base64 WAV of the tab's sound between two wall-clock times (s), for the tab that asks. */
  async tabClip({ segments }, sender) {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (!contexts.length) return { why: 'the tab is not being recorded (open the popup and press Record, or Alt+Shift+A)' };
    if (!sender?.tab) return { why: 'unknown tab' };
    return toOffscreen('offscreen-clip', { tabId: sender.tab.id, segments });
  },

  // ----- vocabulary book -----
  /** The original-audio clip of a saved word or sentence, as a playable data: URL (or null). */
  async getAudio({ id }) {
    const b64 = id ? await local(`audio|${id}`, null) : null;
    return b64 ? `data:audio/wav;base64,${b64}` : null;
  },
  vocab: () => getVocab(),
  /** Everything the overlay needs to colour words: marks, levels of the learning language and its frequency list. */
  async wordStates({ list = true } = {}) {
    const s = await settings();
    const [marks, levels, frequency, ear] = await Promise.all([getMarks(), getLevels(), list ? frequencyWords(s.learnIso) : '', getEar()]);
    return { marks, ear, ...levelsFor(levels, s.learnIso), frequency };
  },
  earGaps: () => getEar(),
  /** "Didn't catch it": the line's known words go on the by-ear list. */
  missedLine: ({ words, line, source }) =>
    locked(async () => {
      const ear = noteEarGaps(await getEar(), (words || []).map(wordKey), { line, source });
      await chrome.storage.local.set({ earGaps: ear });
      return ear;
    }),
  /** Heard and understood in a listening review: off the by-ear list. */
  earHeard: ({ word }) =>
    locked(async () => {
      const ear = { ...(await getEar()) };
      delete ear[wordKey(word)];
      await chrome.storage.local.set({ earGaps: ear });
      return true;
    }),
  /** Mark a word known or ignored (status null clears the mark). */
  markWord: ({ word, status }) =>
    locked(async () => {
      const marks = { ...(await getMarks()) };
      const k = wordKey(word);
      if (status === 'known' || status === 'ignored') marks[k] = status;
      else delete marks[k];
      await chrome.storage.local.set({ wordMarks: marks });
      return marks[k] || null;
    }),
  /** knownTop: "I know the N most common words"; recommendTop: recommend new words down to rank N. */
  async setWordLevels({ knownTop, recommendTop }) {
    const s = await settings();
    const levels = await getLevels();
    const code = frequencyCode(s.learnIso) || s.learnIso;
    const next = { ...levelsFor(levels, s.learnIso) };
    if (Number.isFinite(knownTop)) next.knownTop = Math.max(0, Math.round(knownTop));
    if (Number.isFinite(recommendTop)) next.recommendTop = Math.max(500, Math.round(recommendTop));
    await chrome.storage.local.set({ wordLevels: { ...levels, [code]: next } });
    return next;
  },
  async wordLevels() {
    const s = await settings();
    return { ...levelsFor(await getLevels(), s.learnIso), hasList: Boolean(frequencyUrl(s.learnIso)) };
  },
  async save({ entry }) {
    // Learners who watch without translations still get one stored with the word (translated before the lock).
    const complete = await withTranslation(entry);
    return locked(async () => {
      const list = await getVocab();
      const existing = list.find((x) => x.word === wordKey(entry.word));
      // A word that already has a clip keeps it: the new one would only be an orphan in storage.
      const { audio, ...rest } = complete;
      const withAudio = audio && !existing?.audioId ? await storeAudio(complete) : rest;
      const { words, entry: saved } = saveWord(list, withAudio);
      await setVocab(words);
      const marks = await getMarks();
      if (marks[saved.word]) {
        const { [saved.word]: _, ...rest } = marks;
        await chrome.storage.local.set({ wordMarks: rest });
      }
      return saved;
    });
  },
  /** Translate saved words and sentences that were stored without a translation (older versions). */
  async repairTranslations() {
    const translate = await learnedToNative();
    // Translate a snapshot (slow, network), then write only those translations into the lists as they are now,
    // so reviews, saves and deletions made meanwhile are kept.
    const vocab = await fillTranslations(await getVocab(), translate);
    const sentences = await fillTranslations(await getSentences(), translate);
    if (!vocab.changed && !sentences.changed) return 0;
    const wordT = new Map(vocab.items.filter((x) => x.translation).map((x) => [x.word, x.translation]));
    const lineT = new Map(sentences.items.filter((x) => x.translation).map((x) => [x.text, x.translation]));
    return locked(async () => {
      let fixed = 0;
      const words = (await getVocab()).map((w) => (!w.translation && wordT.has(w.word) ? (fixed++, { ...w, translation: wordT.get(w.word) }) : w));
      const lines = (await getSentences()).map((s) => (!s.translation && lineT.has(s.text) ? (fixed++, { ...s, translation: lineT.get(s.text) }) : s));
      await setVocab(words);
      await setSentences(lines);
      return fixed;
    });
  },
  remove: ({ word }) =>
    locked(async () => {
      const list = await getVocab();
      await dropAudio(list.filter((x) => x.word === wordKey(word)));
      await setVocab(removeWord(list, word));
      return true;
    }),
  removeMany: ({ words }) =>
    locked(async () => {
      let list = await getVocab();
      const keys = new Set(words.map(wordKey));
      await dropAudio(list.filter((x) => keys.has(x.word)));
      for (const w of words) list = removeWord(list, w);
      await setVocab(list);
      return true;
    }),
  /** Other lines the learner's saved words were heard in (reviews rotate through them). */
  addContexts: ({ items }) =>
    locked(async () => {
      const { words, added } = addContexts(await getVocab(), items);
      if (added) await setVocab(words);
      return added;
    }),
  review: ({ word, grade }) =>
    locked(async () => {
      const { words, entry } = reviewWord(await getVocab(), word, grade);
      if (!entry) throw new Error('This word is no longer in your vocabulary.');
      await setVocab(words);
      return entry;
    }),
  csv: async () => toCsv(await getVocab()),
  /** Send every saved word and sentence (with its original audio) to Anki via AnkiConnect. */
  async ankiExport() {
    const s = await settings();
    const deck = s.ankiDeck?.trim() || `Stremio::${s.learnName}`;
    const notes = await buildAnkiNotes({
      words: await getVocab(),
      sentences: await getSentences(),
      deck,
      audioFor: (id) => local(`audio|${id}`, null),
    });
    return { deck, ...(await createAnkiConnect({ url: s.ankiUrl }).exportNotes(notes, deck)) };
  },
  importCsv: ({ text }) =>
    locked(async () => {
      const { words, added } = importWords(await getVocab(), parseCsv(text));
      await setVocab(words);
      return { added, total: words.length };
    }),

  // ----- saved sentences -----
  sentences: () => getSentences(),
  async saveSentence({ sentence }) {
    const complete = await withTranslation(sentence);
    return locked(async () => {
      const list = await getSentences();
      if (list.some((s) => s.text === sentence.text)) return true; // already saved: keep it (and no orphan clip)
      await setSentences(saveSentence(list, await storeAudio(complete)));
      return true;
    });
  },
  /** Add the original audio to a word or sentence saved before its line had finished playing. */
  attachAudio: ({ word, text, audio }) =>
    locked(async () => {
      const isWord = Boolean(word);
      const list = isWord ? await getVocab() : await getSentences();
      const i = list.findIndex((x) => (isWord ? x.word === wordKey(word) : x.text === text));
      if (i < 0 || list[i].audioId) return false;
      list[i] = await storeAudio({ ...list[i], audio });
      await (isWord ? setVocab(list) : setSentences(list));
      return true;
    }),
  reviewSentence: ({ text, grade }) =>
    locked(async () => {
      const { sentences, entry } = reviewSentence(await getSentences(), text, grade);
      if (!entry) throw new Error('This sentence is no longer saved.');
      await setSentences(sentences);
      return entry;
    }),
  removeSentence: ({ text }) =>
    locked(async () => {
      const list = await getSentences();
      await dropAudio(list.filter((x) => x.text === text));
      await setSentences(list.filter((x) => x.text !== text));
      return true;
    }),

  // ----- watch later -----
  watchLater: () => local('watchLater', []),
  saveWatchLater: ({ item }) =>
    locked(async () => {
      const list = (await local('watchLater', [])).filter((x) => x.key !== item.key);
      await chrome.storage.local.set({ watchLater: [{ ...item, added: Date.now() }, ...list].slice(0, 200) });
      return true;
    }),
  removeWatchLater: ({ key }) =>
    locked(async () => {
      await chrome.storage.local.set({ watchLater: (await local('watchLater', [])).filter((x) => x.key !== key) });
      return true;
    }),

  async openPage({ page }) {
    await chrome.tabs.create({ url: chrome.runtime.getURL(page) });
    return true;
  },
  openLearningCenter: () => handlers.openPage({ page: 'learn.html' }),
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.target === 'offscreen') return false; // for the offscreen document
  const handler = handlers[msg?.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg, sender))
    .then((data) => reply({ ok: true, data }), (err) => reply({ ok: false, error: String(err?.message || err) }));
  return true; // async reply
});
