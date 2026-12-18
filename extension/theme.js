// Applies the theme and accent from the settings to an extension page, plus small shared UI helpers.
import { call } from './call.js';

export async function applyTheme(settings) {
  const s = settings || (await call('settings'));
  document.documentElement.dataset.theme = s.theme || 'system';
  document.documentElement.dataset.accent = s.accent || 'amber';
  return s;
}

const ICONS = {
  speak: 'M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  sparkle: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  play: 'M7 4l13 8-13 8z',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7',
  talk: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  upload: 'M12 21V9M7 14l5-5 5 5M5 3h14',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  plus: 'M12 5v14M5 12h14',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM19 11a7 7 0 0 1-14 0M12 18v3',
  send: 'M4 12l16-8-6 16-3-7z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  cards: 'M4 7h12v13H4zM8 4h12v13',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  quote: 'M7 7h4v6H5v-2a4 4 0 0 1 2-4zM15 7h4v6h-6v-2a4 4 0 0 1 2-4z',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'i');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.append(path);
  return svg;
}

export function el(tag, className = '', text = '') {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

export function button(label, { icon: iconName, className = 'btn', title, onClick } = {}) {
  const b = el('button', className);
  if (iconName) b.append(icon(iconName));
  if (label) b.append(label);
  if (title) b.title = title;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export function toast(message, ms = 2200) {
  const t = el('div', 'toast', message);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

/** Speak in the language being learned: a local voice when installed, otherwise the extension's TTS. */
export function createSpeaker(learnIso) {
  let voices = speechSynthesis.getVoices();
  speechSynthesis.addEventListener('voiceschanged', () => (voices = speechSynthesis.getVoices()));
  return async function speak(text) {
    const base = (learnIso === 'iw' ? 'he' : learnIso).split('-')[0];
    const voice = voices.find((v) => v.lang.toLowerCase().startsWith(base));
    if (voice) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.92;
      speechSynthesis.speak(u);
      return;
    }
    try {
      await new Audio(await call('tts', { text })).play();
    } catch {
      /* audio is optional */
    }
  };
}
