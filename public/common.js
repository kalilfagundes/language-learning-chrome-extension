// Shared browser helpers: config from the URL hash, API calls, tokenizing, the lookup tooltip.

export function hashParams() {
  return new URLSearchParams(location.hash.slice(1));
}

export function decodeCfg(segment) {
  try {
    const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export function encodeCfg(cfg) {
  const bytes = new TextEncoder().encode(JSON.stringify(cfg));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function api(cfgSegment) {
  const base = `/${cfgSegment}/api`;
  ttsBase = base;
  const json = async (path, init) => {
    const res = await fetch(base + path, init);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    return res.json();
  };
  const body = (method, data) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const translations = new Map();
  return {
    base,
    async translate(q) {
      if (!translations.has(q)) {
        const p = json(`/translate?q=${encodeURIComponent(q)}`).then((r) => r.translation);
        p.catch(() => translations.get(q) === p && translations.delete(q)); // a failed lookup is tried again next time
        translations.set(q, p);
      }
      return translations.get(q);
    },
    sources: (type, id) => json(`/sources/${type}/${encodeURIComponent(id)}`).then((r) => r.sources),
    transcript: (src, mode) => json(`/transcript?mode=${mode}&src=${encodeURIComponent(src)}`).then((r) => r.cues),
    vocab: () => json('/vocab').then((r) => r.words),
    save: (entry) => json('/vocab', body('POST', entry)).then((r) => r.word),
    remove: (word) => json(`/vocab/${encodeURIComponent(word)}`, { method: 'DELETE' }),
    review: (word, grade) => json(`/vocab/${encodeURIComponent(word)}/review`, body('POST', { grade })).then((r) => r.word),
  };
}

/** Split text into word / non-word pieces; Intl.Segmenter also handles CJK and Thai. */
export function tokenize(text, lang) {
  if (typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter(lang || undefined, { granularity: 'word' });
    return [...seg.segment(text)].map((s) => ({ text: s.segment, word: s.isWordLike }));
  }
  return text.split(/([\p{L}\p{M}\p{N}'’-]+)/u).filter(Boolean).map((t) => ({ text: t, word: /[\p{L}\p{N}]/u.test(t) }));
}

/** Render text as hoverable word spans into `el`. */
export function renderWords(el, text, lang, savedSet) {
  el.textContent = '';
  for (const tok of tokenize(text, lang)) {
    if (!tok.word) {
      el.append(tok.text);
      continue;
    }
    const span = document.createElement('span');
    span.className = 'w';
    span.dataset.word = tok.text;
    if (savedSet?.has(tok.text.toLowerCase())) span.classList.add('saved');
    span.textContent = tok.text;
    el.append(span);
  }
}

// Translator codes that differ from BCP-47 speech codes.
const SPEECH_LANG = { iw: 'he' };

let voices = [];
if ('speechSynthesis' in window) {
  voices = speechSynthesis.getVoices();
  speechSynthesis.addEventListener?.('voiceschanged', () => (voices = speechSynthesis.getVoices()));
}

/** A voice that speaks `lang`, preferring an exact region match (en-US over en-GB for "en-US"). */
export function voiceFor(lang) {
  const want = (SPEECH_LANG[lang] || lang).toLowerCase();
  const base = want.split('-')[0];
  const matches = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === base);
  return (
    matches.find((v) => v.lang.toLowerCase().replace('_', '-') === want && v.localService) ||
    matches.find((v) => v.lang.toLowerCase().replace('_', '-') === want) ||
    matches.find((v) => v.localService) ||
    matches[0] ||
    null
  );
}

let ttsBase = null; // set by api(): server-side TTS in the learned language
let audio = null;

/**
 * Speak text in the language being learned. Uses a browser voice for that language when one
 * is installed, otherwise the addon's server TTS. Never reads it with another language's voice.
 */
export function speak(text, lang) {
  if (!text) return;
  const voice = 'speechSynthesis' in window ? voiceFor(lang) : null;
  if (!voice) {
    if (!ttsBase) return toast(`No ${lang} voice is installed, so audio is unavailable.`, 3500);
    audio?.pause();
    audio = new Audio(`${ttsBase}/tts?q=${encodeURIComponent(text.slice(0, 200))}`);
    audio.playbackRate = 0.95;
    audio.play().catch((err) => toast(`Audio failed: ${err.message}`, 3500));
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

export function toast(msg, ms = 1800) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
}

/**
 * Lookup tooltip shared by hover-on-word and select-a-phrase.
 * show({ text, context, x, y }) translates and offers Save + Speak.
 */
export function createTooltip({ client, ttsLang, isSaved, onSaved }) {
  const tip = document.createElement('div');
  tip.className = 'tip hidden';
  document.body.append(tip);
  let current = null;
  let hideTimer = null;

  tip.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  tip.addEventListener('mouseleave', () => scheduleHide());

  function place(x, y) {
    const r = tip.getBoundingClientRect();
    const left = Math.min(Math.max(8, x - r.width / 2), innerWidth - r.width - 8);
    const top = y - r.height - 12 < 8 ? y + 22 : y - r.height - 12;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  async function show({ text, context = '', x, y }) {
    clearTimeout(hideTimer);
    current = text;
    tip.classList.remove('hidden');
    tip.innerHTML = '';
    const src = el('div', 'src', text);
    const tr = el('div', 'tr muted', '…');
    const actions = el('div', 'actions');
    const saveBtn = el('button', isSaved(text) ? 'saved' : '', isSaved(text) ? '★ Saved' : '☆ Save');
    const speakBtn = el('button', '', '🔊');
    actions.append(saveBtn, speakBtn);
    tip.append(src, tr, actions);
    place(x, y);

    speakBtn.onclick = () => speak(text, ttsLang);
    let translation = '';
    saveBtn.onclick = async () => {
      const word = await client.save({ word: text, translation, context, source: document.title });
      saveBtn.textContent = '★ Saved';
      saveBtn.className = 'saved';
      onSaved?.(word);
    };
    try {
      translation = await client.translate(text);
      if (current !== text) return;
      tr.textContent = translation;
      tr.classList.remove('muted');
      place(x, y);
    } catch (err) {
      tr.textContent = `Translation failed: ${err.message}`;
    }
  }

  function scheduleHide(ms = 250) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      tip.classList.add('hidden');
      current = null;
    }, ms);
  }

  return { show, scheduleHide, element: tip, get open() { return !tip.classList.contains('hidden'); } };
}

export function el(tag, className = '', text = '') {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}
