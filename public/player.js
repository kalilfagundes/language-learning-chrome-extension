import { hashParams, decodeCfg, api, renderWords, createTooltip, speak, toast, el, tokenize } from '/common.js';

const $ = (id) => document.getElementById(id);
const params = hashParams();
const cfgSegment = params.get('cfg');
const cfg = cfgSegment && decodeCfg(cfgSegment);
const type = params.get('type') || 'movie';
const id = params.get('id') || '';
const videoUrl = params.get('video');

if (!cfg) {
  document.body.innerHTML = '<main class="page"><h1>Missing configuration</h1><p>Open this player from a “🎓 Learn” stream in Stremio.</p></main>';
  throw new Error('no config');
}

const { languages } = await fetch('/languages.json').then((r) => r.json());
const iso = (code) => languages.find((l) => l.code === code)?.iso1 || 'en';
const learnLang = iso(cfg.learn);
const client = api(cfgSegment);

const video = $('video');
const wrap = $('videoWrap');
const state = {
  cues: [],
  offset: 0, // ms added to cue times
  loop: false,
  autoPause: false,
  hoverPause: true,
  transMode: 0, // 0 show, 1 blur, 2 hide
  shownIdx: -1, // cue currently displayed
  lineIdx: -1, // cue we are "inside" for loop / auto-pause purposes
  pausedByHover: false,
  saved: new Set(),
};

document.title = `Learning Player · ${id}`;
$('learnLink').href = `/learn.html#cfg=${cfgSegment}`;

// ---------- vocabulary ----------
try {
  for (const w of await client.vocab()) state.saved.add(w.word);
} catch (err) {
  console.warn('vocab', err);
}

const tooltip = createTooltip({
  client,
  ttsLang: learnLang,
  isSaved: (t) => state.saved.has(t.toLowerCase()),
  onSaved: (w) => {
    state.saved.add(w.word);
    document.querySelectorAll('.w').forEach((s) => {
      if (s.dataset.word.toLowerCase() === w.word) s.classList.add('saved');
    });
    toast(`Saved “${w.word}”`);
  },
});

// ---------- video ----------
if (videoUrl) {
  video.src = videoUrl;
  video.addEventListener('error', () => {
    const box = $('videoError');
    box.classList.remove('hidden');
    box.textContent =
      'Your browser cannot play this stream (MKV/HEVC/AC3/DTS files often fail in browsers). ' +
      'Try another “🎓 Learn” stream, preferably MP4 / H.264. The transcript on the right still works.';
  });
} else {
  video.remove();
  wrap.classList.add('no-video');
  for (const b of ['btnPlay', 'btnLoop', 'btnAutoPause', 'btnHoverPause', 'speed', 'syncMinus', 'syncPlus']) $(b).disabled = true;
  $('progressWrap').classList.add('hidden');
}
const hasVideo = Boolean(videoUrl);
const nowMs = () => (hasVideo ? video.currentTime * 1000 : 0);

// ---------- subtitles ----------
async function loadSources() {
  const sel = $('source');
  sel.innerHTML = '';
  let sources = [];
  try {
    sources = id ? await client.sources(type, id) : [];
  } catch (err) {
    toast(`Could not load subtitles: ${err.message}`, 4000);
  }
  if (!sources.length) {
    sel.append(new Option('No subtitles found', ''));
    $('subOrig').textContent = 'No subtitles found for this title in the language you are learning.';
    return;
  }
  sources.forEach((s, i) => sel.append(new Option(`Subtitle #${i + 1} (${s.lang})`, s.url)));
  const remembered = localStorage.getItem(`sll-src-${id}`);
  if (remembered && sources.some((s) => s.url === remembered)) sel.value = remembered;
  await loadTranscript();
}

async function loadTranscript() {
  const src = $('source').value;
  if (!src) return;
  localStorage.setItem(`sll-src-${id}`, src);
  const mode = $('mode').value;
  $('downloadSrt').href = `/${cfgSegment}/track/${mode}.srt?src=${encodeURIComponent(src)}`;
  $('subOrig').textContent = 'Loading and translating subtitles…';
  $('subTrans').textContent = '';
  try {
    state.cues = await client.transcript(src, mode);
  } catch (err) {
    $('subOrig').textContent = `Failed to load subtitles: ${err.message}`;
    return;
  }
  state.shownIdx = -2; // force the next showCue() to repaint, even for "no line"
  state.lineIdx = -1;
  renderTranscript();
  if (hasVideo) update();
  else showCue(0);
}

function cueIndexAt(t) {
  const cues = state.cues;
  let lo = 0;
  let hi = cues.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start + state.offset <= t) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best;
}

function isInside(i, t) {
  const c = state.cues[i];
  return c && t >= c.start + state.offset && t < c.end + state.offset;
}

function showCue(i) {
  if (i === state.shownIdx) return;
  state.shownIdx = i;
  const cue = state.cues[i];
  renderWords($('subOrig'), cue ? cue.text : '', learnLang, state.saved);
  $('subTrans').textContent = cue ? cue.translation : '';
  document.querySelectorAll('.transcript li.current').forEach((li) => li.classList.remove('current'));
  const li = $('transcript').children[i];
  if (li) {
    li.classList.add('current');
    if ($('follow').checked) li.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function renderTranscript() {
  const list = $('transcript');
  list.innerHTML = '';
  state.cues.forEach((cue, i) => {
    const li = el('li');
    li.dataset.i = i;
    const t = el('span', 't', fmt(cue.start));
    const o = el('span', 'o');
    renderWords(o, cue.text, learnLang, state.saved);
    const tr = el('span', 'tr', cue.translation);
    li.append(t, o, tr);
    list.append(li);
  });
}

function fmt(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- playback loop: display, loop line, auto-pause ----------
function update() {
  if (!hasVideo || !state.cues.length) return;
  const t = nowMs();

  if (state.lineIdx >= 0 && !isInside(state.lineIdx, t)) {
    const line = state.cues[state.lineIdx];
    const justEnded = t >= line.end + state.offset && t < line.end + state.offset + 600;
    if (justEnded && state.loop) {
      video.currentTime = (line.start + state.offset) / 1000;
      return;
    }
    if (justEnded && state.autoPause && !video.paused) {
      video.pause();
      state.lineIdx = -1;
      return;
    }
    state.lineIdx = -1;
  }

  const i = cueIndexAt(t);
  if (i >= 0 && isInside(i, t)) state.lineIdx = i;
  // Keep the previous line visible through short gaps, it reads better while learning.
  const keep = i >= 0 && t < state.cues[i].end + state.offset + 2500;
  showCue(keep ? i : -1);

  if (video.duration) $('progress').style.width = `${(video.currentTime / video.duration) * 100}%`;
}

function tick() {
  update();
  if (!video.paused) requestAnimationFrame(tick);
}

if (hasVideo) {
  video.addEventListener('play', () => {
    $('btnPlay').textContent = '⏸';
    requestAnimationFrame(tick);
  });
  video.addEventListener('pause', () => ($('btnPlay').textContent = '▶'));
  video.addEventListener('seeked', update);
  video.addEventListener('timeupdate', () => video.paused && update());
}

// ---------- line navigation ----------
function currentIdx() {
  if (!hasVideo) return state.shownIdx;
  const i = cueIndexAt(nowMs());
  return i;
}

function goTo(i) {
  if (!state.cues.length) return;
  i = Math.max(0, Math.min(state.cues.length - 1, i));
  if (!hasVideo) return showCue(i);
  video.currentTime = (state.cues[i].start + state.offset) / 1000 + 0.01;
  state.lineIdx = i;
  showCue(i);
  video.play();
}

const actions = {
  play: () => hasVideo && (video.paused ? video.play() : video.pause()),
  prev: () => {
    const i = currentIdx();
    const inLine = i >= 0 && hasVideo && nowMs() - (state.cues[i].start + state.offset) > 1200;
    goTo(inLine ? i : i - 1);
  },
  next: () => goTo(currentIdx() + 1),
  replay: () => {
    const i = Math.max(0, currentIdx());
    if (hasVideo) goTo(i);
    else speak(state.cues[i]?.text || '', learnLang);
  },
  loop: () => toggle('loop', 'btnLoop', 'Loop line'),
  autoPause: () => toggle('autoPause', 'btnAutoPause', 'Auto-pause'),
  hoverPause: () => toggle('hoverPause', 'btnHoverPause', 'Hover-pause'),
  trans: () => {
    state.transMode = (state.transMode + 1) % 3;
    document.body.classList.toggle('trans-blur', state.transMode === 1);
    document.body.classList.toggle('trans-hide', state.transMode === 2);
    toast(['Translation shown', 'Translation blurred (hover to reveal)', 'Translation hidden'][state.transMode]);
  },
  speed: (d) => {
    const sel = $('speed');
    const idx = Math.max(0, Math.min(sel.options.length - 1, sel.selectedIndex + d));
    sel.selectedIndex = idx;
    video.playbackRate = Number(sel.value);
    toast(`Speed ${sel.value}×`);
  },
  sync: (d) => {
    state.offset += d;
    $('syncVal').textContent = `${(state.offset / 1000).toFixed(2)}s`;
    state.shownIdx = -2;
    update();
  },
  shadow: () => shadow(),
};

function toggle(key, btn, label) {
  state[key] = !state[key];
  $(btn).classList.toggle('active', state[key]);
  toast(`${label} ${state[key] ? 'on' : 'off'}`);
}

$('btnPlay').onclick = actions.play;
$('btnPrev').onclick = actions.prev;
$('btnNext').onclick = actions.next;
$('btnReplay').onclick = actions.replay;
$('btnLoop').onclick = actions.loop;
$('btnAutoPause').onclick = actions.autoPause;
$('btnHoverPause').onclick = actions.hoverPause;
$('btnTrans').onclick = actions.trans;
$('btnShadow').onclick = actions.shadow;
$('speed').onchange = () => (video.playbackRate = Number($('speed').value));
$('syncMinus').onclick = () => actions.sync(-250);
$('syncPlus').onclick = () => actions.sync(250);
$('source').onchange = loadTranscript;
$('mode').onchange = loadTranscript;
$('progressWrap').onclick = (e) => {
  if (!video.duration) return;
  const r = e.currentTarget.getBoundingClientRect();
  video.currentTime = ((e.clientX - r.left) / r.width) * video.duration;
};
video.onclick = actions.play;

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  const map = {
    ' ': actions.play, a: actions.prev, ArrowLeft: actions.prev, d: actions.next, ArrowRight: actions.next,
    s: actions.replay, l: actions.loop, p: actions.autoPause, h: actions.hoverPause, t: actions.trans, r: actions.shadow,
    '[': () => actions.speed(-1), ']': () => actions.speed(1), ',': () => actions.sync(-250), '.': () => actions.sync(250),
  };
  const fn = map[e.key] || map[e.key.toLowerCase()];
  if (fn) {
    e.preventDefault();
    fn();
  }
});

// ---------- hover / select to translate ----------
let hoverTimer = null;
function contextOf(node) {
  const li = node.closest('li[data-i]');
  if (li) return state.cues[li.dataset.i]?.text || '';
  return state.cues[state.shownIdx]?.text || '';
}

document.addEventListener('mouseover', (e) => {
  const w = e.target.closest?.('.w');
  if (!w || hasSelection()) return;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    const r = w.getBoundingClientRect();
    tooltip.show({ text: w.dataset.word, context: contextOf(w), x: r.left + r.width / 2, y: r.top });
  }, 180);
});
document.addEventListener('mouseout', (e) => {
  if (e.target.closest?.('.w')) {
    clearTimeout(hoverTimer);
    tooltip.scheduleHide(350);
  }
});

function hasSelection() {
  const s = getSelection();
  return s && !s.isCollapsed && s.toString().trim().length > 0;
}

document.addEventListener('mouseup', (e) => {
  if (tooltip.element.contains(e.target)) return;
  setTimeout(() => {
    if (!hasSelection()) return;
    const sel = getSelection();
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 300) return;
    const anchor = sel.anchorNode?.parentElement;
    if (!anchor?.closest('#subs, #transcript')) return;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    clearTimeout(hoverTimer);
    tooltip.show({ text, context: contextOf(anchor), x: r.left + r.width / 2, y: r.top });
  }, 10);
});

// Hover-pause: stop the video while the learner reads the subtitle.
$('subs').addEventListener('mouseenter', () => {
  if (hasVideo && state.hoverPause && !video.paused) {
    state.pausedByHover = true;
    video.pause();
  }
});
$('subs').addEventListener('mouseleave', (e) => {
  if (tooltip.element.contains(e.relatedTarget)) return;
  resumeAfterHover();
});
tooltip.element.addEventListener('mouseleave', (e) => {
  if (!$('subs').contains(e.relatedTarget)) resumeAfterHover();
});
function resumeAfterHover() {
  if (!state.pausedByHover || hasSelection()) return;
  state.pausedByHover = false;
  video.play();
}

// Clicking a transcript line (outside a word) jumps to it.
$('transcript').addEventListener('click', (e) => {
  if (e.target.closest('.w') || hasSelection()) return;
  const li = e.target.closest('li[data-i]');
  if (li) goTo(Number(li.dataset.i));
});

// ---------- shadowing (speech recognition) ----------
function normalize(s) {
  return tokenize(s.toLowerCase(), learnLang).filter((t) => t.word).map((t) => t.text.replace(/[’']/g, ''));
}

function shadow() {
  const i = Math.max(0, hasVideo ? currentIdx() : state.shownIdx);
  const cue = state.cues[i];
  if (!cue) return;
  const box = $('shadowResult');
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (hasVideo) video.pause();
  box.classList.remove('hidden');
  if (!Recognition) {
    box.textContent = 'Speech recognition is not available in this browser (try Chrome or Edge). Listen and repeat:';
    speak(cue.text, learnLang);
    return;
  }
  const rec = new Recognition();
  rec.lang = learnLang;
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  box.textContent = `🎤 Say: “${cue.text}”`;
  rec.onresult = (ev) => {
    const said = ev.results[0][0].transcript;
    const target = normalize(cue.text);
    const heard = new Set(normalize(said));
    const hits = target.filter((w) => heard.has(w)).length;
    const score = target.length ? Math.round((hits / target.length) * 100) : 0;
    box.innerHTML = '';
    box.append(el('strong', '', `${score}% · `));
    for (const w of target) box.append(el('span', heard.has(w) ? 'hit' : 'miss', w), ' ');
    box.append(el('div', 'muted', `Heard: “${said}”`));
  };
  rec.onerror = (ev) => (box.textContent = `Speech recognition error: ${ev.error}`);
  rec.start();
}

await loadSources();
