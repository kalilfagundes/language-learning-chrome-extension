import { call } from './call.js';
import { GRADES, isDue, schedule } from './lib/srs.js';
import { cardKind, makeCloze, findClozeWord, rotateContext, saidRight } from './lib/cards.js';
import { PLAYER_SHORTCUTS, REVIEW_SHORTCUTS, comboFromEvent, keyLabel, resolveShortcuts, matchShortcut, findConflicts } from './lib/shortcuts.js';
import { applyTheme, icon, el, button, toast, createSpeaker } from './theme.js';

const $ = (id) => document.getElementById(id);
const settings = await applyTheme();
const speak = createSpeaker(settings.learnIso);
const DAY = 86400000;
let words = [];
let ear = {}; // words missed by ear while watching ("Didn't catch it"): reviewed by listening until heard
let queue = [];
let sessionTotal = 0;

// ---------- original audio (the line as it was said in the film) ----------
let player = null;
async function playOriginal(item) {
  const url = await call('getAudio', { id: item.audioId }).catch(() => null);
  if (!url) return false;
  player?.pause();
  player = new Audio(url);
  await player.play().catch(() => {});
  return true;
}
const originalButton = (item, small = true) =>
  button(small ? '' : 'Original', { icon: 'play', className: `btn ghost${small ? ' icon sm' : ' sm'}`, title: 'Play the original audio from the video', onClick: () => playOriginal(item) });

// ---------- header links & toolbar buttons ----------
$('links').append(
  button('Reader', { icon: 'book', className: 'btn ghost', onClick: () => call('openPage', { page: 'reader.html' }) }),
  button('AI Talk', { icon: 'talk', className: 'btn ghost', onClick: () => call('openPage', { page: 'talk.html' }) }),
);
$('addBtn').append(icon('plus'), 'Add');
$('importBtn').append(icon('upload'), 'Import CSV');
$('csv').append(icon('download'), 'Export CSV');
$('anki').append(icon('upload'), 'Send to Anki');
$('backupBtn').append(icon('download'), 'Backup');
$('restoreBtn').append(icon('upload'), 'Restore');
$('deleteSelected').append(icon('trash'), 'Delete selected');

// ---------- tabs ----------
function showTab(name) {
  for (const b of $('tabs').children) b.classList.toggle('active', b.dataset.tab === name);
  for (const t of ['review', 'vocab', 'sentences', 'watch', 'settings']) $(`tab-${t}`).classList.toggle('hidden', t !== name);
  if (name === 'settings') renderShortcuts();
  if (name === 'sentences') renderSentences();
  if (name === 'watch') renderWatch();
}
for (const b of $('tabs').children) b.onclick = () => showTab(b.dataset.tab);

// ---------- data ----------
/**
 * A saved sentence as a review card: its text is the "context", and one of your saved words in it (if any)
 * is the word blanked in fill-the-gap mode.
 */
const sentenceCard = (s) => ({ ...s, isSentence: true, context: s.text, word: findClozeWord(s.text, words) || '' });

const cardId = (c) => (c.isSentence ? `s:${c.text}` : `w:${c.word}`);

async function refresh() {
  const [vocab, sentences, watch, gaps] = await Promise.all([call('vocab'), call('sentences'), call('watchLater'), call('earGaps').catch(() => ({}))]);
  words = vocab;
  ear = gaps || {};
  const now = Date.now();
  // Words and saved sentences share one queue, oldest due first.
  const fresh = [...words.filter((w) => isDue(w, now)), ...sentences.filter((s) => isDue(s, now)).map(sentenceCard)];
  // Keep this session's cards coming back in a few minutes ("Again"), as long as they still exist.
  const latest = new Map([...words.map((w) => [`w:${w.word}`, w]), ...sentences.map((s) => [`s:${s.text}`, sentenceCard(s)])]);
  const ids = new Set(fresh.map(cardId));
  for (const c of queue) {
    const id = cardId(c);
    if (!ids.has(id) && latest.has(id)) {
      fresh.push(latest.get(id));
      ids.add(id);
    }
  }
  fresh.sort((a, b) => (a.due ?? 0) - (b.due ?? 0));
  // The card on screen stays on screen (even with its answer showing) unless it was deleted.
  const shown = queue[0] && !$('flashCard').classList.contains('hidden') ? cardId(queue[0]) : null;
  const keepShown = shown && ids.has(shown);
  if (keepShown) fresh.unshift(...fresh.splice(fresh.findIndex((c) => cardId(c) === shown), 1));
  queue = fresh;
  sessionTotal = Math.max(sessionTotal, queue.length);
  const startOfDay = new Date().setHours(0, 0, 0, 0);
  const all = [...words, ...sentences];
  $('statTotal').textContent = words.length;
  $('statDue').textContent = queue.length;
  $('statLearned').textContent = all.filter((w) => (w.interval ?? 0) >= 21).length;
  $('statToday').textContent = all.filter((w) => (w.last ?? 0) >= startOfDay).length;
  $('countVocab').textContent = words.length || '';
  $('countSentences').textContent = sentences.length || '';
  $('countWatch').textContent = watch.length || '';
  renderList();
  if (!keepShown) nextCard();
  if (!$('tab-sentences').classList.contains('hidden')) renderSentences();
  if (!$('tab-watch').classList.contains('hidden')) renderWatch();
}
// Words, sentences and bookmarks saved from Stremio (or elsewhere) while this page is open show up here.
let refreshTimer = null;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !['vocab', 'sentences', 'watchLater', 'earGaps'].some((k) => k in changes)) return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 300);
});

// ---------- flashcards (FSRS) ----------
const fmtInterval = (days) => (days < 30 ? `${days}d` : days < 365 ? `${Math.round(days / 30)}mo` : `${(days / 365).toFixed(1)}y`);
/** Time until a card is due: minutes and hours for learning steps, then days/months/years. */
const fmtDelay = (ms) => {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`;
  return fmtInterval(Math.round(ms / DAY));
};
const LEARN_AHEAD = 20 * 60000; // like Anki: cards due within 20 minutes come back in this session

// Review modes: classic (word → meaning), listening (hear the line → understand it), cloze (fill the gap).
let reviewMode = 'classic';
try {
  reviewMode = localStorage.getItem('reviewMode') || 'classic';
} catch {}
let kind = 'classic';
// Fill-the-gap hint (the translation): shown, or hidden behind a "Show hint" button.
let showHint = true;
try {
  showHint = localStorage.getItem('clozeHint') !== 'off';
} catch {}
const paintHintToggle = () => {
  $('hintToggle').classList.toggle('active', showHint);
  $('hintToggle').textContent = showHint ? 'Hint: on' : 'Hint: off';
};
paintHintToggle();
$('hintToggle').onclick = () => {
  showHint = !showHint;
  try {
    localStorage.setItem('clozeHint', showHint ? 'on' : 'off');
  } catch {}
  paintHintToggle();
  if (kind === 'cloze' && $('back').classList.contains('hidden')) nextCard();
};
for (const b of $('reviewMode').children) {
  b.classList.toggle('active', b.dataset.v === reviewMode);
  b.onclick = () => {
    reviewMode = b.dataset.v;
    try {
      localStorage.setItem('reviewMode', reviewMode);
    } catch {}
    for (const x of $('reviewMode').children) x.classList.toggle('active', x === b);
    nextCard();
  };
}

/** The line with the saved word marked. */
function contextWithMark(card) {
  const c = makeCloze(card.context, card.word);
  return c ? [c.before, el('mark', '', c.answer), c.after] : [card.context || ''];
}
/** The line as it was said: the original clip, else the voice reading it. */
async function playLine(card) {
  if (!(card.audioId && (await playOriginal(card)))) speak(card.context || card.word);
}

function nextCard() {
  const card = queue[0] && rotateContext(queue[0]);
  $('flashEmpty').classList.toggle('hidden', Boolean(card));
  $('flashCard').classList.toggle('hidden', !card);
  $('progress').style.width = sessionTotal ? `${((sessionTotal - queue.length) / sessionTotal) * 100}%` : '0';
  if (!card) return;
  kind = cardKind(card, reviewMode);
  // A word missed by ear is trained by ear: a listening card whenever it can be one (not while saying cards).
  const missedByEar = !card.isSentence && ear[card.word];
  if (missedByEar && reviewMode !== 'speak' && cardKind(card, 'listening') === 'listening') kind = 'listening';
  const front = $('front');
  const ctx = $('ctx');
  front.textContent = '';
  ctx.textContent = '';
  const back = $('back');
  back.textContent = card.translation || '(no translation saved)';
  if (card.grammar) back.append(el('div', 'gram muted', card.grammar));
  back.classList.add('hidden');
  if (kind === 'listening') {
    front.append(button('Play the line again', { icon: 'play', className: 'btn', onClick: () => playLine(card) }));
    ctx.append(el('span', 'muted', 'Listen and try to understand it, then show the answer.'));
    if (missedByEar) ctx.append(el('div', 'muted', `👂 You missed “${card.word}” by ear ${missedByEar.n > 1 ? `${missedByEar.n} times` : 'while watching'}`));
    playLine(card);
  } else if (kind === 'speak') {
    // The meaning (and the line with a gap, when there is one): the learner says the word or sentence.
    const answer = card.isSentence ? card.text : card.word;
    front.append(card.translation);
    front.classList.add('cloze');
    const c = !card.isSentence && makeCloze(card.context, card.word);
    if (c) ctx.append(c.before, el('span', 'blank', '_____'), c.after);
    else if (!card.isSentence) ctx.append(el('span', 'muted', 'Say the word.'));
    else ctx.append(el('span', 'muted', 'Say the sentence.'));
    const said = el('div', 'said muted', '');
    const mic = button('Say it', { icon: 'mic', className: 'btn mic', onClick: () => listen(answer, mic, said) });
    ctx.append(el('div', '', ''), mic, said);
  } else if (kind === 'cloze') {
    const c = makeCloze(card.context, card.word);
    front.append(c.before, el('span', 'blank', '_____'), c.after, ' ');
    // The line as it was said (not played by itself: hearing it gives the answer away).
    front.append(button('', { icon: card.audioId ? 'play' : 'speak', className: 'btn ghost icon sm', title: 'Listen to the line', onClick: () => playLine(card) }));
    front.classList.add('cloze');
    const hint = el('span', 'muted', `Hint: ${card.translation || '…'}`);
    if (showHint) ctx.append(hint);
    else {
      const peek = button('Show hint', { className: 'btn ghost sm', onClick: () => peek.replaceWith(hint) });
      ctx.append(peek);
    }
  } else if (card.isSentence) {
    // Sentence: read it, understand it; the original audio is a click away (and plays with the answer).
    front.append(card.text, ' ', button('', { icon: card.audioId ? 'play' : 'speak', className: 'btn ghost icon sm', title: 'Listen', onClick: () => playLine(card) }));
    if (card.source) ctx.append(el('span', 'muted', card.source));
  } else {
    front.append(card.word);
    front.append(button('', { icon: 'speak', className: 'btn ghost icon', title: 'Listen', onClick: () => speak(card.word) }));
    if (card.audioId) front.append(originalButton(card, false));
    if (card.context) ctx.append(...contextWithMark(card));
    if (card.otherScene && card.source) ctx.append(el('div', 'muted', `Heard again in ${card.source}`));
    speak(card.word);
  }
  front.classList.toggle('cloze', kind === 'cloze' || kind === 'speak' || card.isSentence);
  const area = $('gradeArea');
  area.innerHTML = '';
  area.append(button('Show answer', { className: 'btn primary', onClick: reveal }));
  area.firstChild.style.gridColumn = '1 / -1';
}

function reveal() {
  if (grading) return;
  const card = queue[0] && rotateContext(queue[0]);
  if (!card || !$('back').classList.contains('hidden')) return;
  $('back').classList.remove('hidden');
  if (kind === 'listening') {
    // The answer: the line written out, the word and its meaning.
    $('front').textContent = '';
    if (card.isSentence) {
      $('front').append(...contextWithMark(card), ' ', button('', { icon: 'play', className: 'btn ghost icon sm', title: 'Play the line', onClick: () => playLine(card) }));
      $('ctx').textContent = card.source || '';
    } else {
      $('front').append(card.word, button('', { icon: 'play', className: 'btn ghost icon sm', title: 'Play the line', onClick: () => playLine(card) }));
      $('ctx').textContent = '';
      $('ctx').append(...contextWithMark(card));
    }
  } else if (kind === 'cloze') {
    $('front').querySelector('.blank')?.replaceWith(el('mark', '', makeCloze(card.context, card.word).answer));
    $('ctx').textContent = '';
    playLine(card);
  } else if (kind === 'speak') {
    rec?.abort();
    $('back').textContent = '';
    $('back').append(card.isSentence ? card.text : card.word, ' ', button('', { icon: 'speak', className: 'btn ghost icon sm', title: 'Listen', onClick: () => speak(card.isSentence ? card.text : card.word) }));
    $('ctx').querySelector('.blank')?.replaceWith(el('mark', '', makeCloze(card.context, card.word)?.answer || card.word));
    $('ctx').querySelector('.mic')?.remove();
    if (card.isSentence) playLine(card);
    else speak(card.word);
  } else if (card.isSentence) playLine(card);
  else if (card.audioId) playOriginal(card); // hear the word in its real sentence
  const area = $('gradeArea');
  area.innerHTML = '';
  const now = Date.now();
  const keys = reviewKeys();
  for (const [label, g, key, cls] of [['Again', GRADES.again, keyLabel(keys.again), 'g-again'], ['Hard', GRADES.hard, keyLabel(keys.hard), 'g-hard'], ['Good', GRADES.good, keyLabel(keys.good), 'g-good'], ['Easy', GRADES.easy, keyLabel(keys.easy), 'g-easy']]) {
    const b = el('button', `btn ${cls}${g === GRADES.good ? ' primary' : ''}`);
    b.append(label, el('small', '', `${fmtDelay(schedule(card, g, now).due - now)} · ${key}`));
    b.onclick = () => grade(g);
    area.append(b);
  }
}

// ---------- "Say it": speech recognition in the learning language ----------
const SPEECH_LOCALE = { en: 'en-US', pt: 'pt-BR', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', ru: 'ru-RU', zh: 'zh-CN' };
let rec = null;
function listen(answer, mic, said) {
  if (rec) return rec.stop(); // second click: stop listening
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    said.textContent = 'This browser cannot listen: say it out loud, then show the answer.';
    return;
  }
  rec = new Recognition();
  rec.lang = SPEECH_LOCALE[settings.learnIso] || settings.learnIso;
  rec.maxAlternatives = 5;
  mic.classList.add('rec');
  said.className = 'said muted';
  said.textContent = 'Listening…';
  rec.onresult = (ev) => {
    const guesses = [...ev.results[0]].map((a) => a.transcript);
    const ok = saidRight(answer, guesses);
    said.className = `said ${ok ? 'ok' : 'no'}`;
    said.textContent = `${ok ? '✓' : '✗'} Heard: “${guesses[0]}”`;
    reveal();
  };
  rec.onerror = (ev) => {
    said.className = 'said muted';
    said.textContent = ev.error === 'network' || ev.error === 'not-allowed' ? 'Speech recognition is not available here: say it out loud, then show the answer.' : `Speech: ${ev.error}`;
  };
  rec.onend = () => {
    mic.classList.remove('rec');
    rec = null;
  };
  rec.start();
}

// One grade at a time: a double press must not grade the next card unseen.
let grading = false;
async function grade(g) {
  if (grading || !queue[0] || $('back').classList.contains('hidden')) return;
  grading = true;
  const card = queue.shift();
  const heard = kind === 'listening' && !card.isSentence && ear[card.word] && g >= GRADES.good;
  $('gradeArea').innerHTML = '';
  try {
    const updated = card.isSentence
      ? sentenceCard(await call('reviewSentence', { text: card.text, grade: g }))
      : await call('review', { word: card.word, grade: g });
    // Learning / relearning steps are minutes away: keep those cards in this session, ordered by due time.
    if (updated.due - Date.now() <= LEARN_AHEAD) {
      queue.push(updated);
      queue.sort((a, b) => (a.due ?? 0) - (b.due ?? 0));
      sessionTotal += 1;
    }
    // Understood by ear in a listening card: off the by-ear list.
    if (heard) {
      delete ear[card.word];
      call('earHeard', { word: card.word }).catch(() => {});
    }
    if ((card.last ?? 0) < new Date().setHours(0, 0, 0, 0)) $('statToday').textContent = Number($('statToday').textContent) + 1;
  } catch (err) {
    toast(err.message, 4000); // e.g. deleted meanwhile: move on
  } finally {
    grading = false;
    $('statDue').textContent = queue.length;
    nextCard();
  }
}

document.addEventListener('keydown', (e) => {
  if (e.target.matches?.('input, textarea') || $('tab-review').classList.contains('hidden')) return;
  if (e.repeat) return; // a held key is not several answers
  const id = matchShortcut(reviewKeys(), e); // Ctrl+1… (browser tabs) do not match the plain keys
  if (!id) return;
  e.preventDefault();
  if (id === 'reveal') return reveal();
  const g = { again: GRADES.again, hard: GRADES.hard, good: GRADES.good, easy: GRADES.easy }[id];
  if (!$('back').classList.contains('hidden')) grade(g);
});

// ---------- shortcuts (Settings tab) ----------
let shortcuts = settings.shortcuts || {}; // { player: {id: combo}, review: {id: combo} }
function reviewKeys() {
  return resolveShortcuts(REVIEW_SHORTCUTS, shortcuts.review);
}
function renderReviewHint() {
  const k = reviewKeys();
  const hint = $('reviewHint');
  hint.textContent = '';
  hint.append(el('kbd', '', keyLabel(k.reveal)), ' show answer · ');
  for (const id of ['again', 'hard', 'good', 'easy']) hint.append(el('kbd', '', keyLabel(k[id])), ` ${id}  `);
}
renderReviewHint();

let capturing = null; // stops a second capture while one is listening
function renderShortcuts() {
  for (const [boxId, defs, group] of [['scPlayer', PLAYER_SHORTCUTS, 'player'], ['scReview', REVIEW_SHORTCUTS, 'review']]) {
    const map = resolveShortcuts(defs, shortcuts[group]);
    const clashes = findConflicts(map);
    const box = $(boxId);
    box.innerHTML = '';
    for (const d of defs) {
      const row = el('div', 'sc-row');
      const name = el('span', '', d.label);
      const clash = clashes.find(([a, b]) => a === d.id || b === d.id);
      if (clash) {
        const other = defs.find((x) => x.id === (clash[0] === d.id ? clash[1] : clash[0]));
        name.append(el('span', 'note', `Same keys as “${other.label}”`));
      } else if (group === 'player' && map[d.id] && !/^(Ctrl|Alt|Meta)\+/.test(map[d.id])) {
        name.append(el('span', 'note', 'Without Alt or Ctrl it can clash with Stremio’s own keys'));
      }
      const custom = shortcuts[group]?.[d.id] !== undefined && shortcuts[group][d.id] !== d.key;
      const key = el('button', `sc-key${custom ? ' custom' : ''}${clash ? ' clash' : ''}`, keyLabel(map[d.id]));
      key.type = 'button';
      key.title = custom ? `Default: ${keyLabel(d.key)}` : 'Click, then press the new keys';
      key.onclick = () => captureShortcut(group, d, key);
      row.append(name, key);
      box.append(row);
    }
  }
}
function captureShortcut(group, def, key) {
  if (capturing) capturing();
  key.classList.add('listening');
  key.textContent = 'Press keys…';
  const onKey = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    let combo;
    if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) combo = null;
    else if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.metaKey) combo = '';
    else {
      combo = comboFromEvent(e);
      if (!combo) return; // only a modifier so far: wait for the key
    }
    stop();
    if (combo !== null) {
      shortcuts = { ...shortcuts, [group]: { ...shortcuts[group], [def.id]: combo } };
      await call('saveSettings', { settings: { shortcuts } });
      renderReviewHint();
    }
    renderShortcuts();
  };
  const stop = () => {
    removeEventListener('keydown', onKey, true);
    capturing = null;
  };
  capturing = () => {
    stop();
    renderShortcuts();
  };
  addEventListener('keydown', onKey, true);
}
$('scReset').onclick = async () => {
  if (!confirm('Put every shortcut back to its default?')) return;
  shortcuts = {};
  await call('saveSettings', { settings: { shortcuts } });
  renderReviewHint();
  renderShortcuts();
};
$('scChrome').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

// The embedded settings form grows with its content; theme and shortcut changes made elsewhere apply here.
function fitSettingsFrame() {
  const frame = $('settingsFrame');
  const doc = frame.contentDocument;
  if (!doc?.body) return;
  const fit = () => (frame.style.height = `${doc.documentElement.scrollHeight + 8}px`);
  new ResizeObserver(fit).observe(doc.body);
  fit();
}
$('settingsFrame').addEventListener('load', fitSettingsFrame);
if ($('settingsFrame').contentDocument?.readyState === 'complete') fitSettingsFrame(); // loaded before this script ran
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'sync' || !changes.settings) return;
  const next = changes.settings.newValue || {};
  shortcuts = next.shortcuts || {};
  renderReviewHint();
  if (!$('tab-settings').classList.contains('hidden') && !capturing) renderShortcuts();
  applyTheme(next);
});

// ---------- vocabulary ----------
const selected = new Set();
function dueLabel(w) {
  if (!w.due) return el('span', 'chip acc', 'new');
  const days = Math.round((w.due - Date.now()) / DAY);
  if (days <= 0) return el('span', 'chip warn', 'due');
  return el('span', `chip${w.interval >= 21 ? ' good' : ''}`, `in ${fmtInterval(days)}`);
}

function renderList() {
  const q = $('search').value.trim().toLowerCase();
  const rows = $('rows');
  rows.innerHTML = '';
  const shown = shownWords();
  if (!shown.length) rows.append(el('div', 'empty', words.length ? 'No matches.' : 'Your saved words will appear here.'));
  for (const w of shown) {
    const item = el('div', 'item');
    const check = el('input');
    check.type = 'checkbox';
    check.checked = selected.has(w.word);
    check.onchange = () => {
      if (check.checked) selected.add(w.word);
      else selected.delete(w.word);
      updateSelection();
    };
    const word = el('span', 'w', w.word);
    word.append(button('', { icon: 'speak', className: 'btn ghost icon sm', title: 'Listen', onClick: () => speak(w.word) }));
    if (w.audioId) word.append(originalButton(w));
    const del = button('', {
      icon: 'trash',
      className: 'btn ghost icon sm',
      title: 'Delete',
      onClick: async () => {
        await call('remove', { word: w.word });
        selected.delete(w.word);
        refresh();
      },
    });
    const due = el('span', 'due');
    due.append(dueLabel(w));
    item.append(check, word, el('span', '', w.translation || ''), el('span', 'ctx', w.context || ''), el('span', 'row', ''));
    item.lastChild.append(due, del);
    rows.append(item);
  }
  updateSelection();
}

/** The words the search shows: "Select all" and bulk delete act on these only. */
function shownWords() {
  const q = $('search').value.trim().toLowerCase();
  return words.filter((x) => !q || x.word.includes(q) || (x.translation || '').toLowerCase().includes(q));
}
function updateSelection() {
  for (const w of [...selected]) if (!words.some((x) => x.word === w)) selected.delete(w);
  $('deleteSelected').classList.toggle('hidden', !selected.size);
  $('deleteSelected').lastChild.textContent = `Delete ${selected.size} selected`;
  const shown = shownWords();
  $('selectAll').checked = shown.length > 0 && shown.every((w) => selected.has(w.word));
}
$('selectAll').onchange = () => {
  selected.clear();
  if ($('selectAll').checked) shownWords().forEach((w) => selected.add(w.word));
  renderList();
};
$('deleteSelected').onclick = async () => {
  if (!confirm(`Delete ${selected.size} words from your vocabulary? This cannot be undone.`)) return;
  await call('removeMany', { words: [...selected] });
  selected.clear();
  refresh();
};
$('search').oninput = renderList;

$('addForm').onsubmit = async (e) => {
  e.preventDefault();
  const word = $('addWord').value.trim();
  if (!word) return;
  const translation = await call('translate', { q: word });
  await call('save', { entry: { word, translation, source: 'Added manually' } });
  $('addWord').value = '';
  toast(`Added “${word}” — ${translation}`);
  refresh();
};

$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = async () => {
  const file = $('importFile').files[0];
  if (!file) return;
  const { added, total } = await call('importCsv', { text: await file.text() });
  toast(`Imported ${added} new words · ${total} in your book`);
  $('importFile').value = '';
  refresh();
};

$('csv').onclick = async () => {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([await call('csv')], { type: 'text/csv' }));
  a.download = 'vocabulary.csv';
  a.click();
  URL.revokeObjectURL(a.href);
};

$('anki').onclick = async () => {
  const btn = $('anki');
  btn.disabled = true;
  try {
    const { added, skipped, deck } = await call('ankiExport');
    toast(`Anki · ${added} new card${added === 1 ? '' : 's'} in “${deck}”${skipped ? ` · ${skipped} already there` : ''}`);
  } catch (err) {
    toast(err.message, 8000);
  } finally {
    btn.disabled = false;
  }
};

$('backupBtn').onclick = async () => {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([await call('backup')], { type: 'application/json' }));
  a.download = `language-learning-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Backup saved · keep it somewhere safe (API keys are not included)');
};
$('restoreBtn').onclick = () => $('restoreFile').click();
$('restoreFile').onchange = async () => {
  const file = $('restoreFile').files[0];
  $('restoreFile').value = '';
  if (!file) return;
  try {
    const { words, sentences } = await call('restore', { text: await file.text() });
    toast(`Restored · ${words} new word${words === 1 ? '' : 's'}, ${sentences} new sentence${sentences === 1 ? '' : 's'} (the rest merged)`, 5000);
    setTimeout(() => location.reload(), 2500); // settings (theme, languages) may have changed too
  } catch (err) {
    toast(err.message, 6000);
  }
};

// ---------- sentences ----------
async function renderSentences() {
  const list = $('sentenceList');
  const sentences = await call('sentences');
  list.innerHTML = ''; // after the wait: two quick renders never leave duplicate rows
  if (!sentences.length) return list.append(el('div', 'empty', 'Lines you save with ★ (Alt+K) while watching appear here.'));
  for (const s of sentences) {
    const row = el('div', 'sentence');
    const acts = el('span', 'row');
    if (s.audioId) acts.append(originalButton(s));
    acts.append(
      button('', { icon: 'speak', className: 'btn ghost icon sm', title: 'Listen (text-to-speech)', onClick: () => speak(s.text) }),
      button('', {
        icon: 'trash',
        className: 'btn ghost icon sm',
        title: 'Delete',
        onClick: async () => {
          await call('removeSentence', { text: s.text });
          renderSentences();
          refresh();
        },
      }),
    );
    row.append(el('span', 't', s.text), acts, el('span', 'muted', s.translation || ''), el('span'), el('span', 'muted', s.source ? `— ${s.source}` : ''));
    list.append(row);
  }
}

// ---------- watch later ----------
async function renderWatch() {
  const list = $('watchList');
  const items = await call('watchLater');
  list.innerHTML = '';
  if (!items.length) return list.append(el('div', 'empty', 'Press the bookmark button in the player (Stremio or YouTube) to keep a video for later.'));
  for (const it of items) {
    const row = el('div', 'watch');
    const info = el('div');
    const mins = `${Math.floor(it.at / 60)}:${String(it.at % 60).padStart(2, '0')}`;
    info.append(el('b', '', it.title || it.key), el('div', 'muted', `${it.line ? `“${it.line}” · ` : ''}at ${mins}`));
    const acts = el('span', 'row');
    const open = el('a', 'btn sm primary');
    open.href = it.url;
    open.target = '_blank';
    open.append(icon('play'), 'Resume');
    acts.append(
      open,
      button('', {
        icon: 'trash',
        className: 'btn ghost icon sm',
        title: 'Remove',
        onClick: async () => {
          await call('removeWatchLater', { key: it.key });
          renderWatch();
          refresh();
        },
      }),
    );
    row.append(el('span', 'thumb', '🎬'), info, acts);
    list.append(row);
  }
}

await refresh();
// Words or sentences saved without a translation (older versions) get one now.
call('repairTranslations')
  .then((fixed) => {
    if (fixed) {
      toast(`Added missing translations to ${fixed} saved item${fixed > 1 ? 's' : ''}`);
      refresh();
    }
  })
  .catch(() => {});
if (location.hash === '#settings') showTab('settings'); // from the popup's "Keyboard shortcuts" link
