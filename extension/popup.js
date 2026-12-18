import { call } from './call.js';
import { applyTheme, icon } from './theme.js';

const $ = (id) => document.getElementById(id);
// Inside the Learning Center's Settings tab: just the settings (no launch buttons, no tab recording).
const embedded = new URLSearchParams(location.search).has('embedded');
if (embedded) document.documentElement.classList.add('embedded');
document.getElementById('shortcutsLink').onclick = () => call('openPage', { page: 'learn.html#settings' });
const [languages, models, settings] = await Promise.all([call('languages'), call('claudeModels'), call('settings')]);
await applyTheme(settings);

for (const sel of [$('learn'), $('native')]) for (const l of languages) sel.append(new Option(l.name, l.code));
for (const m of models) $('claudeModel').append(new Option(m, m));

const launch = [
  ['learnCenter', 'cards', 'Flashcards', () => call('openLearningCenter')],
  ['reader', 'book', 'Reader', () => call('openPage', { page: 'reader.html' })],
  ['talk', 'talk', 'AI Talk', () => call('openPage', { page: 'talk.html' })],
];
for (const [id, iconName, label, fn] of launch) {
  $(id).append(icon(iconName), label);
  $(id).onclick = fn;
}

// Original audio of saved lines: when the page cannot read the video's sound (Stremio's cross-origin streams,
// protected streaming players), the extension records the tab instead. Chrome only allows that after the
// extension was opened on the tab (this popup). The overlay runs on these players:
const PLAYER_PAGES =
  /^https:\/\/([\w-]+\.)*(web\.stremio\.com|app\.strem\.io|youtube\.com|netflix\.com|disneyplus\.com|primevideo\.com|max\.com|hbomax\.com|coursera\.org|udemy\.com|ted\.com|vimeo\.com|edx\.org|deeplearning\.ai|bilibili\.com|zdf\.de)\//;
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const overlayHere = (id) =>
  new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(id, { type: 'sll-ping' }, { frameId: 0 }, (res) => resolve(!chrome.runtime.lastError && res === true));
    } catch {
      resolve(false);
    }
    setTimeout(() => resolve(false), 800);
  });
if (tab && !embedded && (PLAYER_PAGES.test(tab.url || '') || (await overlayHere(tab.id)))) {
  $('audioCard').classList.remove('hidden');
  let recording = false;
  const paintRecording = () => {
    $('audioStatus').textContent = recording
      ? 'Recording this tab · lines you save keep their sound (Alt+Shift+A also starts it).'
      : 'Saved lines can keep the sound from the video.';
    $('audioBtn').textContent = recording ? 'Stop' : 'Record';
    $('audioBtn').classList.toggle('primary', !recording);
  };
  recording = await call('tabAudioStatus', { tabId: tab.id }).catch(() => false);
  paintRecording();
  $('audioBtn').onclick = async () => {
    $('audioBtn').disabled = true;
    try {
      if (recording) await call('stopTabAudio', { tabId: tab.id });
      else {
        const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
        await call('startTabAudio', { tabId: tab.id, streamId });
      }
      recording = !recording;
      paintRecording();
    } catch (err) {
      $('audioStatus').textContent = err.message;
    }
    $('audioBtn').disabled = false;
  };
}

const TEXT = ['learn', 'native', 'engine', 'deeplKey', 'anthropicKey', 'claudeModel', 'pronounceEngine', 'openPronounceUrl', 'ankiDeck'];
const CHECKS = ['translationFirst', 'showRomanization', 'wordColors', 'selectTranslate', 'highlightPages', 'floatingButton'];
for (const k of TEXT) $(k).value = settings[k] ?? '';
for (const k of CHECKS) $(k).checked = settings[k] !== false;
$('translationFirst').checked = Boolean(settings.translationFirst);

// Word states: how many of the language's most common words the learner knows, and how far suggestions go.
// Kept per language and saved at once (open video tabs repaint).
const levels = await call('wordLevels').catch(() => null);
if (levels) {
  const pick = (id, v) => {
    const sel = $(id);
    if (![...sel.options].some((o) => Number(o.value) === v)) sel.append(new Option(String(v), String(v)));
    sel.value = String(v);
  };
  pick('knownTop', levels.knownTop);
  pick('recommendTop', levels.recommendTop);
  if (!levels.hasList) {
    $('wordLevelsBox').style.display = 'none';
    $('wordLevelsNote').textContent = 'No word-frequency list for this language: colours come from your own marks and flashcards.';
  }
  const saveLevels = () => call('setWordLevels', { knownTop: Number($('knownTop').value), recommendTop: Number($('recommendTop').value) });
  $('knownTop').onchange = saveLevels;
  $('recommendTop').onchange = saveLevels;
}

// OpenPronounce: list the languages it supports and say, for the language being learned, what will score shadowing.
const opLangs = await call('pronounceLanguages');
const baseOf = (code) => (languages.find((l) => l.code === code)?.iso1 || '').split('-')[0];
const nameOfBase = (base) => languages.find((l) => l.iso1.split('-')[0] === base)?.name.replace(/ \(.*\)$/, '') || base;
function syncPronounce() {
  const usingOp = $('pronounceEngine').value === 'openpronounce';
  $('opBox').classList.toggle('hidden', !usingOp);
  const learnBase = baseOf($('learn').value);
  const learnName = $('learn').selectedOptions[0]?.text || '';
  const chips = $('opLangs');
  chips.innerHTML = '';
  for (const base of opLangs) {
    const chip = document.createElement('span');
    chip.className = `chip${base === learnBase ? ' acc current' : ''}`;
    chip.textContent = nameOfBase(base);
    chips.append(chip);
  }
  const status = $('opLangStatus');
  const supported = opLangs.includes(learnBase);
  status.className = `op-status ${supported ? 'ok' : 'no'}`;
  status.innerHTML = '';
  const b = document.createElement('b');
  b.textContent = supported ? `✓ ${learnName} is supported.` : `✗ ${learnName} is not supported.`;
  status.append(b, supported
    ? ' OpenPronounce will score your shadowing, sound by sound.'
    : ' Shadowing will use the browser’s speech recognition instead (word match, no sound-level score).');
  if (supported && learnBase !== 'en') status.append(' Only English was validated against human raters; other languages use a generic scorer.');
}
$('pronounceEngine').onchange = syncPronounce;
$('learn').addEventListener('change', syncPronounce);
syncPronounce();
$('opTest').onclick = async () => {
  $('opStatus').textContent = 'Checking…';
  const ok = await call('pronounceHealth', { url: $('openPronounceUrl').value.trim() || 'http://localhost:8000' }).catch(() => false);
  $('opStatus').textContent = ok ? '✓ Connected' : '✗ Not reachable — is the server running?';
};

// Appearance: theme segmented control + accent swatches, previewed live.
let theme = settings.theme || 'system';
let accent = settings.accent || 'amber';
const ACCENTS = { amber: '#ffc862', violet: '#9b8cff', blue: '#62b6ff', green: '#5ee39b', pink: '#ff8cc6' };
function paintAppearance() {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.accent = accent;
  for (const b of $('theme').children) b.classList.toggle('active', b.dataset.v === theme);
  for (const b of $('accent').children) b.classList.toggle('active', b.dataset.v === accent);
}
// Appearance is saved at once (closing the popup used to drop it).
const saveAppearance = () => call('saveSettings', { settings: { theme, accent } }).catch(() => {});
for (const b of $('theme').children) b.onclick = () => ((theme = b.dataset.v), paintAppearance(), saveAppearance());
for (const [name, color] of Object.entries(ACCENTS)) {
  const b = document.createElement('button');
  b.dataset.v = name;
  b.title = name;
  b.style.background = color;
  b.onclick = () => ((accent = name), paintAppearance(), saveAppearance());
  $('accent').append(b);
}
paintAppearance();

$('save').onclick = async () => {
  const patch = { theme, accent };
  for (const k of TEXT) patch[k] = $(k).value.trim();
  for (const k of CHECKS) patch[k] = $(k).checked;
  if (patch.engine === 'deepl' && !patch.deeplKey) return ($('status').textContent = 'Add a DeepL key to use DeepL.');
  if (patch.engine === 'claude' && !patch.anthropicKey) return ($('status').textContent = 'Add a Claude API key to use Claude.');
  await call('saveSettings', { settings: patch });
  $('status').textContent = '✓ Saved. Open video tabs pick up the changes.';
};
