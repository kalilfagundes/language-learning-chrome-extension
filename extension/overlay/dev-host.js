// Development host: runs the overlay on public/mock-stremio.html against the local addon server,
// so the overlay can be exercised without installing the extension. Not shipped in the extension.
// public/dev-youtube.js runs it on youtube.com too (sllSiteEnv adds the YouTube parts; the server is on :7000).
const sllOrigin = location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? '' : 'http://localhost:7000';
// Default for pages without ?cfg=: learning German, translating into Brazilian Portuguese, test user.
const sllCfg = new URLSearchParams(location.search).get('cfg') || 'eyJsZWFybiI6ImdlciIsIm5hdGl2ZSI6InBvYiIsInVzZXIiOiJkZXZ0ZXN0In0';
const sllApi = `${sllOrigin}/${sllCfg}/api`;

async function sllJson(path, init) {
  const res = await fetch(sllApi + path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const sllDevEnv = {
  async settings() {
    const b64 = sllCfg.replace(/-/g, '+').replace(/_/g, '/');
    const cfg = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
    const { languages } = await fetch(`${sllOrigin}/languages.json`).then((r) => r.json());
    const iso = (code) => languages.find((l) => l.code === code)?.iso1 || 'en';
    // localStorage.devPronounce = '1' turns on the OpenPronounce path; tests answer it through window.__devPronounce.
    return { ...cfg, learnIso: iso(cfg.learn), nativeIso: iso(cfg.native), pronounceEnabled: localStorage.getItem('devPronounce') === '1' };
  },
  sources: (type, id) => sllJson(`/sources/${type}/${encodeURIComponent(id)}`).then((r) => r.sources),
  transcript: (src, mode) => sllJson(`/transcript?mode=${mode}&src=${encodeURIComponent(src)}`).then((r) => r.cues),
  translate: (q) => sllJson(`/translate?q=${encodeURIComponent(q)}`).then((r) => r.translation),
  episodeWords: (src) => sllJson(`/episode-words?src=${encodeURIComponent(src)}`).then((r) => r.words),
  vocab: () => sllJson('/vocab').then((r) => r.words),
  // Word states in localStorage, the frequency list straight from GitHub (CORS-enabled).
  async wordStates(list = true) {
    const { learnIso } = await sllDevEnv.settings();
    const marks = JSON.parse(localStorage.getItem('devWordMarks') || '{}');
    const ear = JSON.parse(localStorage.getItem('devEarGaps') || '{}');
    const levels = JSON.parse(localStorage.getItem('devWordLevels') || '{}');
    const url = list ? frequencyUrl(learnIso) : '';
    const frequency = url ? parseFrequency(await fetch(url).then((r) => r.text()).catch(() => '')).join('\n') : '';
    return { marks, ear, knownTop: DEFAULT_KNOWN_TOP, recommendTop: DEFAULT_RECOMMEND_TOP, ...levels, frequency };
  },
  async missedLine(words, line, source) {
    const ear = noteEarGaps(JSON.parse(localStorage.getItem('devEarGaps') || '{}'), words, { line, source });
    localStorage.setItem('devEarGaps', JSON.stringify(ear));
    return ear;
  },
  async markWord(word, status) {
    const marks = JSON.parse(localStorage.getItem('devWordMarks') || '{}');
    if (status) marks[word.toLowerCase()] = status;
    else delete marks[word.toLowerCase()];
    localStorage.setItem('devWordMarks', JSON.stringify(marks));
    return status || null;
  },
  save: (entry) =>
    sllJson('/vocab', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) }).then((r) => r.word),
  tts: async (text) => `${sllApi}/tts?q=${encodeURIComponent(text)}`,
  exportSrt: (src, mode) => fetch(`${sllOrigin}/${sllCfg}/track/${mode}.srt?src=${encodeURIComponent(src)}`).then((r) => r.text()),
  saveSentence: async (sentence) => ((window.__lastSentence = sentence), true),
  attachAudio: async (target, audio) => ((window.__attached = { ...target, audio }), true),
  exposeDebug: (api) => (window.__sll = api),
  // Straight to Wiktionary (CORS-enabled).
  grammar: async (word, sentence) => ({ ...(await grammarLookup(word, 'de')), separable: await separableLookup(sentence || '', word, 'de') }),
  mediaTitle: async (type, id, videoId) => {
    // Dev only: same Cinemeta lookup the extension background does (title formatting kept minimal here).
    const meta = (await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${id}.json`).then((r) => r.json()))?.meta;
    const [, s, e] = String(videoId).split(':');
    if (!s) return meta?.year ? `${meta.name} (${meta.year})` : meta?.name;
    const v = meta?.videos?.find((x) => x.id === videoId);
    return `${meta.name} · S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}${v?.name ? ` · ${v.name}` : ''}`;
  },
  removeSentence: async () => true,
  removeWord: async (word) => ((window.__removedWord = word), true),
  sentences: async () => [],
  saveWatchLater: async (item) => ((window.__watch = item), true),
  pronounce: async (audio, mime, text) => {
    if (!window.__devPronounce) throw new Error('OpenPronounce server not reachable (dev page)');
    return window.__devPronounce(audio, mime, text);
  },
  aiAsk: async () => 'AI answers run in the Chrome extension (add your Claude key in its settings).',
  openTalk: () => window.open('about:blank', '_blank'),
  // Dictionary and AI run in the extension background only.
  aiExplain: async () => 'AI explanations run in the Chrome extension (add your Claude key in its settings).',
  aiGrammar: async () => 'AI grammar runs in the Chrome extension (add your Claude key in its settings).',
  aiSummary: async () => 'AI summaries run in the Chrome extension (add your Claude key in its settings).',
  openLearningCenter: () => window.open(`${sllOrigin}/learn.html#cfg=${sllCfg}`, '_blank'),
};
startLanguageOverlay(typeof sllSiteEnv === 'function' ? sllSiteEnv(sllDevEnv) : sllDevEnv);
