import { call } from './call.js';
import { applyTheme, icon, el, button, toast, createSpeaker } from './theme.js';

const $ = (id) => document.getElementById(id);
const settings = await applyTheme();
const speak = createSpeaker(settings.learnIso);
const params = new URLSearchParams(location.search);

const SCENES = [
  ['☕', 'Ordering at a café', 'Order drinks and a snack'],
  ['🍽️', 'Dinner at a restaurant', 'Book a table, order, pay'],
  ['✈️', 'At the airport', 'Check-in, security, delays'],
  ['🏨', 'Hotel check-in', 'Rooms, problems, requests'],
  ['💼', 'Job interview', 'Talk about your experience'],
  ['🩺', 'At the doctor', 'Describe symptoms'],
  ['🛍️', 'Shopping for clothes', 'Sizes, prices, returns'],
  ['👋', 'Small talk with a neighbour', 'Weather, weekend, hobbies'],
];
let activeScene = SCENES[0][1]; // the scene's name, highlighted in the list
let scenePrompt = activeScene; // what the AI is told (the episode scene adds a transcript excerpt)
let history = [];
let busy = false;

// Episode scene: opened from the player's AI tab with ?src=<subtitle url>&title=<page title>.
if (params.get('src')) {
  const title = (params.get('title') || 'the episode').replace(/\s*[-–|]\s*Stremio.*$/i, '');
  SCENES.unshift(['🎬', `Talking about “${title}”`, 'The film or episode you just watched']);
  activeScene = scenePrompt = SCENES[0][1];
  call('episodeText', { src: params.get('src') })
    .then((text) => {
      if (activeScene !== SCENES[0][1]) return;
      scenePrompt = `Chatting with the learner about the film or episode "${title}" they just watched. Ask about the story and characters. Transcript excerpt:\n${text.slice(0, 6000)}`;
    })
    .catch(() => {});
}

function renderScenes() {
  const box = $('scenes');
  box.innerHTML = '';
  for (const [e, name, hint] of SCENES) {
    const b = el('button', `scene${name === activeScene ? ' active' : ''}`);
    const label = el('span');
    label.append(name, el('small', '', hint));
    b.append(el('span', 'e', e), label);
    b.onclick = () => {
      activeScene = scenePrompt = name;
      $('custom').value = '';
      start();
    };
    box.append(b);
  }
}

function addMessage(role, text, extra = {}) {
  const msg = el('div', `msg ${role === 'user' ? 'me' : 'ai'}`);
  msg.append(el('div', 'bubble', text));
  if (role === 'assistant') {
    const meta = el('div', 'meta');
    const tr = el('div', `translation${$('showTr').checked ? '' : ' hidden'}`, extra.translation || '');
    meta.append(
      button('', { icon: 'speak', className: 'btn ghost icon sm', title: 'Listen', onClick: () => speak(text) }),
      button('', { icon: 'eye', className: 'btn ghost icon sm', title: 'Translation', onClick: () => tr.classList.toggle('hidden') }),
    );
    msg.append(meta, tr);
  }
  $('messages').append(msg);
  $('messages').scrollTop = $('messages').scrollHeight;
}

let conversation = 0; // bumped when the scene changes: a reply for the old scene is dropped
async function turn() {
  if (busy) return;
  busy = true;
  const mine = conversation;
  const typing = el('div', 'typing', 'Your partner is typing…');
  $('messages').append(typing);
  $('messages').scrollTop = $('messages').scrollHeight;
  try {
    const out = await call('aiTalk', { scene: $('custom').value.trim() || scenePrompt, history, level: $('level').value });
    typing.remove();
    if (mine !== conversation) {
      busy = false;
      return turn(); // the scene changed while waiting: open the new one
    }
    // Attach the correction to the learner's last message, then show the reply.
    history.push({ role: 'assistant', content: out.reply });
    if (out.correction) {
      const c = el('div', 'msg me');
      const box = el('div', 'correction');
      box.append(el('b', '', 'Tip: '), out.correction);
      c.append(box);
      $('messages').append(c);
    }
    addMessage('assistant', out.reply, { translation: out.translation });
    if ($('autoSpeak').checked) speak(out.reply);
  } catch (err) {
    typing.remove();
    if (mine === conversation) addMessage('assistant', `⚠️ ${err.message}`);
    else {
      busy = false;
      return turn();
    }
  }
  busy = false;
}

function start() {
  conversation += 1;
  history = [];
  $('messages').innerHTML = '';
  renderScenes();
  turn();
}

$('composer').onsubmit = (e) => {
  e.preventDefault();
  const text = $('input').value.trim();
  if (!text || busy) return;
  $('input').value = '';
  history.push({ role: 'user', content: text });
  addMessage('user', text);
  turn();
};
$('showTr').onchange = () => document.querySelectorAll('.translation').forEach((t) => t.classList.toggle('hidden', !$('showTr').checked));
$('custom').addEventListener('change', () => $('custom').value.trim() && start());

// ---------- voice input (falls back to typing when the browser has no speech service) ----------
const SPEECH_LOCALE = { en: 'en-US', pt: 'pt-BR', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', ru: 'ru-RU' };
$('mic').append(icon('mic'));
$('send').append(icon('send'), 'Send');
let rec = null;
$('mic').onclick = () => {
  if (rec) return rec.stop(); // second click: stop listening
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return toast('Voice input needs Chrome or Edge — type instead.');
  rec = new Recognition();
  rec.lang = SPEECH_LOCALE[settings.learnIso] || settings.learnIso;
  rec.interimResults = true;
  $('mic').classList.add('rec');
  rec.onresult = (ev) => {
    $('input').value = [...ev.results].map((r) => r[0].transcript).join('');
    if (ev.results[ev.results.length - 1].isFinal) $('composer').requestSubmit();
  };
  rec.onerror = (ev) => {
    toast(ev.error === 'network' ? 'This browser has no speech service — type your answer instead.' : `Voice input: ${ev.error}`, 3500);
    $('input').focus();
  };
  rec.onend = () => {
    $('mic').classList.remove('rec');
    rec = null;
  };
  rec.start();
};

if (!settings.anthropicKey) {
  addMessage('assistant', 'AI Talk uses Claude. Add your Claude API key in the extension settings (click the 🎓 icon), then reload this page.');
  renderScenes();
} else start();
