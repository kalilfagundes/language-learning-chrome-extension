// Learning overlay drawn on top of a web video player: Stremio Web (web.stremio.com, app.strem.io), YouTube and the
// streaming and course sites in src/sites.js.
// Concatenated after stremio-web.js and answer-check.js by build.js. `env` provides the data
// (see bridge.js): settings, sources, transcript, translate, define, episodeWords, vocab, save,
// saveSentence, saveWatchLater, tts, exportSrt, aiExplain, aiGrammar, aiSummary, aiAsk, openLearningCenter, openTalk.
// Optional, per site (youtube-host.js): locate() → { info, video } (default: the Stremio player route),
// suspended() → true while the <video> plays something else (an ad), onNavigate(check), resumeUrl(seconds),
// seek(video, seconds) for players that break when currentTime is set directly (sites-host.js).

function startLanguageOverlay(env) {
  // Netflix stops with an error when a page script sets currentTime: sites like that seek through their player.
  const seek = (v, seconds) => (env.seek ? env.seek(v, seconds) : (v.currentTime = seconds));
  // Where the subtitles sit on the video clock: the learner's own nudge plus what the site measured (sites-host.js
  // follows Prime Video's own captions, which move when ads are stitched into the video).
  const off = () => state.offset + (env.timeOffset?.() || 0);
  const P = 'sll';
  const PANEL_WIDTH = 380;
  const ACCENTS = { amber: '#ffc862', violet: '#9b8cff', blue: '#62b6ff', green: '#5ee39b', pink: '#ff8cc6' };
  const state = {
    settings: null,
    key: '',
    src: '',
    cues: [],
    offset: 0,
    loop: false,
    autoPause: 'off', // 'off' | 'all' (after every line) | 'i1' (after lines with exactly one new word)
    newOnly: localStorage.getItem('sll-newonly') === '1', // show only the lines that have a new word
    lineNew: new Map(), // cue index → its new words; cleared whenever the word states change
    quiz: null, // { questions, choices, i } while the end-of-episode quiz is open
    quizOffered: '', // subtitle file the quiz was already offered for
    prep: null, // { words, i, revealed, before, after } while "Prepare the episode" is open
    prepOffered: '', // subtitle file the preparation was already offered for
    contextsFrom: '', // subtitle file whose lines were already added as contexts of saved words
    savedNow: new Set(), // words saved while watching this episode (asked first in the quiz)
    hoverPause: true,
    transMode: 0, // 0 show, 1 blur, 2 hide translation, 3 listening test (hide the original, translation as a hint)
    enabled: true,
    panel: false,
    panelTab: 'transcript',
    shownIdx: -2,
    lineIdx: -1,
    pausedByHover: false,
    saved: new Set(),
    vocabMap: new Map(), // saved word → its flashcard (the interval says learning or known)
    ws: null, // word states: { marks, knownTop, recommendTop, ranks }
    savedLines: new Set(), // texts of sentences the learner starred
    video: null,
    words: null, // episode words for state.src
    wordFollow: false,
    size: Number(localStorage.getItem('sll-size')) || 2, // 1 small, 2 medium, 3 large
    lift: Number(localStorage.getItem('sll-lift')) || 13, // subtitle distance from the bottom, in %
    dictation: false,
    dictationIdx: -1, // line waiting for the learner's answer
    shadowing: false,
    shadowIdx: -1, // line the learner is repeating out loud
    aiLog: [], // grammar explanations and answers shown in the AI tab
    summary: null,
  };
  const translations = new Map();

  // ---------- icons (24×24 line icons) ----------
  const ICON_PATHS = {
    prev: 'M6 5v14M19 6l-9 6 9 6z',
    replay: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
    missed: 'M7 9a5 5 0 0 1 10 0c0 3-3 4-3 6.5a2.5 2.5 0 0 1-5 0M10 9.5a2 2 0 0 1 4 0M4 4l16 16',
    next: 'M18 5v14M5 6l9 6-9 6z',
    loop: 'M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
    autoPause: 'M10 9v6M14 9v6M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
    hoverPause: 'M9 4v9l-2-2-2 1 4 7h8l2-6-1-2-3 0V4a1.5 1.5 0 0 0-3 0v5',
    shadow: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM19 11a7 7 0 0 1-14 0M12 18v3',
    dictation: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
    trans: 'M4 5h8M8 3v2M6 5c0 4 3 7 6 8M10 5c0 3-3 7-6 8M13 20l4-9 4 9M14.5 17h5',
    wordFollow: 'M4 7h16M4 12h10M4 17h6M17 14l2 2 3-3',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
    bookmark: 'M6 3h12v18l-6-4-6 4z',
    grammar: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z',
    export: 'M12 3v12M7 10l5 5 5-5M5 21h14',
    panel: 'M4 4h16v16H4zM14 4v16',
    learn: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7',
    off: 'M6 6l12 12M18 6L6 18',
    speak: 'M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13',
    sparkle: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z',
    talk: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
    known: 'M5 12l5 5 9-10',
    quiz: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
    ignore: 'M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-3 3.4M6.6 6.6C4.3 8.2 3 12 3 12s4 6 9 6a9 9 0 0 0 4.4-1.2',
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICON_PATHS[name]);
    svg.append(path);
    return svg;
  }

  // ---------- styles ----------
  const style = document.createElement('style');
  style.textContent = `
  /* Stremio Web has a universal rule (* { font-size: 1rem; margin: 0; ... }) that would shrink every word <span>.
     Inherit instead; the specific rules below still set sizes where we want them. */
  .${P}-root *, .${P}-tip * { font-size: inherit; line-height: inherit; }
  .${P}-root { --acc: ${ACCENTS.amber}; --acc-soft: color-mix(in srgb, var(--acc) 22%, transparent);
    --glass: rgba(16,17,20,.74); --glass-2: rgba(28,29,33,.92); --line: rgba(255,255,255,.1); --text: #f4f5f7; --muted: #a3a8b3;
    position: fixed; z-index: 2147483000; pointer-events: none; font-family: Inter, system-ui, 'Segoe UI', sans-serif; color: var(--text); }
  .${P}-root * { box-sizing: border-box; }
  /* Full screen: both join the top layer as popovers (see position()); undo the browser's popover box. */
  .${P}-root[popover], .${P}-tip[popover] { inset: auto; margin: 0; overflow: visible; }
  .${P}-root[popover] { border: 0; padding: 0; background: none; }
  .${P}-root svg, .${P}-tip svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

  /* caption card */
  .${P}-subs { position: absolute; left: 5%; right: 5%; bottom: 13%; display: flex; justify-content: center; }
  .${P}-panel-open .${P}-subs { right: calc(${PANEL_WIDTH}px + 3%); }
  .${P}-card { pointer-events: auto; max-width: min(92%, 1100px); text-align: center; padding: 10px 22px 12px; border-radius: 16px;
    background: var(--glass); backdrop-filter: blur(10px) saturate(1.2); -webkit-backdrop-filter: blur(10px) saturate(1.2);
    box-shadow: 0 8px 30px rgba(0,0,0,.35); transition: opacity .2s; }
  .${P}-card:has(.${P}-orig:empty):has(.${P}-trans:empty):has(.${P}-exercise:empty) { opacity: 0; pointer-events: none; }
  .${P}-roman { font-size: clamp(12px, 1.35vw, 18px); color: var(--muted); letter-spacing: .02em; margin-bottom: 2px; }
  .${P}-orig { font-size: clamp(18px, 2.4vw, 34px); font-weight: 650; line-height: 1.3; text-shadow: 0 1px 2px rgba(0,0,0,.6); }
  .${P}-trans { font-size: clamp(14px, 1.7vw, 23px); color: #d5d8de; margin-top: 4px; line-height: 1.35; transition: filter .15s; }
  .${P}-roman:empty, .${P}-orig:empty, .${P}-trans:empty { display: none; }
  .${P}-origrow { display: flex; align-items: center; justify-content: center; gap: 8px; }
  .${P}-origrow:has(.${P}-orig:empty) { display: none; }
  .${P}-linestar, .${P}-rowstar { flex: none; display: grid; place-items: center; border: 0; background: transparent; color: var(--muted);
    cursor: pointer; padding: 4px; border-radius: 8px; transition: color .12s, background .12s, opacity .12s; }
  .${P}-linestar:hover, .${P}-rowstar:hover { color: var(--acc); background: rgba(255,255,255,.08); }
  .${P}-linestar.on, .${P}-rowstar.on { color: var(--acc); }
  .${P}-linestar.on svg, .${P}-rowstar.on svg { fill: currentColor; }
  .${P}-linestar svg { width: 20px; height: 20px; }
  .${P}-row { position: relative; }
  .${P}-rowstar { position: absolute; top: 6px; right: 6px; opacity: 0; }
  .${P}-rowstar svg { width: 16px; height: 16px; }
  .${P}-row:hover .${P}-rowstar, .${P}-rowstar.on { opacity: 1; }
  .${P}-size-1 .${P}-orig { font-size: clamp(14px, 1.8vw, 25px); } .${P}-size-1 .${P}-trans { font-size: clamp(12px, 1.35vw, 17px); }
  .${P}-size-3 .${P}-orig { font-size: clamp(22px, 3.2vw, 46px); } .${P}-size-3 .${P}-trans { font-size: clamp(16px, 2.2vw, 30px); }
  .${P}-blur .${P}-trans, .${P}-blur .${P}-row .tr { filter: blur(7px); transition: filter .12s; }
  /* Held "peek" shortcut: show what the translation mode blurs or hides, only while the key is down. */
  .${P}-peek.${P}-blur .${P}-trans, .${P}-peek.${P}-blur .${P}-row .tr { filter: none; }
  .${P}-peek.${P}-hide .${P}-trans, .${P}-peek.${P}-hide .${P}-row .tr { display: revert; }
  .${P}-peek.${P}-listen .${P}-orig, .${P}-peek.${P}-listen .${P}-roman { filter: none; }
  .${P}-blur .${P}-trans:hover, .${P}-blur .${P}-row:hover .tr { filter: none; }
  .${P}-hide .${P}-trans, .${P}-hide .${P}-row .tr { display: none; }
  .${P}-listen .${P}-orig, .${P}-listen .${P}-roman { filter: blur(9px); transition: filter .15s; }
  .${P}-listen .${P}-card:hover .${P}-orig, .${P}-listen .${P}-card:hover .${P}-roman { filter: none; }

  /* words */
  .${P}-w { cursor: pointer; border-radius: 5px; padding: 0 1px; transition: background .12s; }
  .${P}-w:hover { background: var(--acc-soft); }
  .${P}-w.saved { color: var(--acc); }
  .${P}-guessing { filter: blur(8px); cursor: pointer; transition: filter .2s; }
  .${P}-w.guess { color: var(--acc); box-shadow: inset 0 -3px 0 var(--acc); }
  /* word states: recommended new words (i+1) underlined, known ones plain, ignored ones faded */
  .${P}-w.st-ear { text-decoration: underline dotted #6cb6ff; text-decoration-thickness: 2px; text-underline-offset: 5px; }
  .${P}-w.st-rec { text-decoration: underline solid #ff6b6b; text-decoration-thickness: 2px; text-underline-offset: 5px; }
  .${P}-w.saved.st-known { color: inherit; }
  .${P}-w.st-ignored { opacity: .55; }
  .${P}-chip { font: 600 12px Inter, system-ui, sans-serif; color: var(--text); padding: 7px 10px; border-radius: 10px; background: var(--glass);
    backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border: 1px solid var(--line); cursor: pointer; white-space: nowrap; }
  .${P}-chip b { color: var(--acc); }
  .${P}-chip .rec { color: #ff6b6b; }
  .${P}-w.now { color: var(--acc); box-shadow: inset 0 -2px 0 var(--acc); }
  .${P}-w.inphrase { text-decoration: underline dotted color-mix(in srgb, var(--acc) 80%, transparent); text-underline-offset: 5px; text-decoration-thickness: 2px; }

  /* toolbar */
  .${P}-bar { position: absolute; top: 14px; right: 14px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end;
    max-width: calc(100% - 28px); pointer-events: auto; opacity: 0; transform: translateY(-4px); transition: opacity .2s, transform .2s; }
  .${P}-panel-open .${P}-bar { right: calc(${PANEL_WIDTH}px + 14px); max-width: calc(100% - ${PANEL_WIDTH}px - 28px); }
  .${P}-active .${P}-bar, .${P}-bar:hover, .${P}-bar:focus-within, .${P}-bar:has(.${P}-pop.open) { opacity: 1; transform: none; }
  .${P}-group { display: flex; gap: 2px; padding: 3px; border-radius: 12px; background: var(--glass); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
    border: 1px solid var(--line); }
  .${P}-ib { position: relative; display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 9px; background: transparent;
    color: var(--text); cursor: pointer; padding: 0; }
  .${P}-ib:hover { background: rgba(255,255,255,.1); }
  .${P}-ib.on { color: var(--acc); background: var(--acc-soft); }
  .${P}-ib[data-tip]:hover::after { content: attr(data-tip); position: absolute; top: calc(100% + 8px); right: 0; white-space: nowrap; font-size: 12px;
    padding: 5px 8px; border-radius: 7px; background: var(--glass-2); color: var(--text); pointer-events: none; box-shadow: 0 4px 14px rgba(0,0,0,.3); }

  /* settings popover */
  .${P}-pop { position: absolute; top: calc(100% + 8px); right: 0; width: 280px; padding: 12px; border-radius: 14px; background: var(--glass-2);
    border: 1px solid var(--line); box-shadow: 0 12px 34px rgba(0,0,0,.45); display: none; font-size: 13px; pointer-events: auto; }
  .${P}-pop.open { display: block; }
  .${P}-pop label { display: block; color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .06em; margin: 10px 0 5px; }
  .${P}-pop label:first-child { margin-top: 0; }
  .${P}-pop select { width: 100%; }
  .${P}-pop select, .${P}-seg button, .${P}-pill { font: 13px Inter, system-ui, sans-serif; color: var(--text); background: rgba(255,255,255,.06);
    border: 1px solid var(--line); border-radius: 9px; padding: 6px 8px; cursor: pointer; }
  .${P}-seg { display: flex; gap: 4px; } .${P}-seg button { flex: 1; } .${P}-seg button.on, .${P}-pill.on { border-color: var(--acc); color: var(--acc); background: var(--acc-soft); }
  .${P}-seg .val { flex: 1.3; display: grid; place-items: center; color: var(--muted); }

  /* side panel */
  .${P}-panel { position: absolute; top: 0; right: 0; bottom: 0; width: ${PANEL_WIDTH}px; background: rgba(14,15,18,.95); backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px); border-left: 1px solid var(--line); pointer-events: auto; display: none; flex-direction: column; font-size: 14px; }
  .${P}-panel-open .${P}-panel { display: flex; }
  .${P}-tabs { display: flex; gap: 8px; padding: 12px; align-items: center; border-bottom: 1px solid var(--line); }
  .${P}-tabs .grow { flex: 1; }
  .${P}-seg.tabsSeg { padding: 3px; background: rgba(255,255,255,.05); border-radius: 11px; flex: 1; }
  .${P}-seg.tabsSeg button { border: 0; background: transparent; border-radius: 8px; }
  .${P}-seg.tabsSeg button.on { background: rgba(255,255,255,.1); color: var(--text); }
  .${P}-list { overflow: auto; flex: 1; padding: 8px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
  .${P}-row { padding: 9px 11px; border-radius: 12px; cursor: pointer; margin-bottom: 2px; }
  .${P}-row:hover { background: rgba(255,255,255,.05); }
  .${P}-row.current { background: var(--acc-soft); box-shadow: inset 3px 0 0 var(--acc); }
  .${P}-row .t { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .${P}-row .o { display: block; line-height: 1.45; }
  .${P}-row .tr { display: block; color: var(--muted); font-size: 13px; margin-top: 2px; }
  .${P}-word { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; align-items: center; padding: 10px 11px; border-radius: 12px; }
  .${P}-word:hover { background: rgba(255,255,255,.05); }
  .${P}-word b { font-size: 15px; } .${P}-word .n { color: var(--muted); font-size: 12px; font-weight: 400; }
  .${P}-word b.rec { text-decoration: underline solid #ff6b6b; text-decoration-thickness: 2px; text-underline-offset: 4px; }
  .${P}-word .ex { grid-column: 1 / -1; color: var(--muted); font-size: 12px; }
  .${P}-word .acts { display: flex; gap: 4px; }
  .${P}-empty { color: var(--muted); padding: 14px; line-height: 1.5; }
  .${P}-ai { padding: 6px 6px 14px; line-height: 1.55; }
  .${P}-ai h4 { margin: 12px 4px 8px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
  .${P}-ai .box { white-space: pre-wrap; background: rgba(255,255,255,.04); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; margin-bottom: 8px; }
  .${P}-ai .box b { display: block; margin-bottom: 4px; }
  .${P}-ai .muted { color: var(--muted); padding: 0 4px; }
  .${P}-ask { display: flex; gap: 6px; margin: 0 2px 8px; }
  .${P}-ask input { flex: 1; font: 14px Inter, system-ui, sans-serif; color: var(--text); background: rgba(255,255,255,.06); border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; }
  .${P}-pill.primary { background: var(--acc); color: #17130a; border-color: var(--acc); font-weight: 600; }

  /* exercises */
  .${P}-exercise { margin-top: 10px; font-size: 15px; color: var(--text); }
  .${P}-exercise:empty { display: none; }
  .${P}-exercise input { font: 16px Inter, system-ui, sans-serif; width: min(560px, 70vw); padding: 9px 12px; border-radius: 10px; border: 1px solid var(--line);
    background: rgba(255,255,255,.08); color: #fff; outline: none; }
  .${P}-exercise input:focus { border-color: var(--acc); }
  .${P}-exercise .ok { color: #5ee39b; } .${P}-exercise .bad { color: #ff7b7b; text-decoration: underline wavy; }
  .${P}-exercise .score { display: inline-block; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: var(--acc-soft); color: var(--acc); margin-right: 6px; }
  .${P}-exercise .assess-head { display: flex; gap: 6px; align-items: center; justify-content: center; flex-wrap: wrap; margin-bottom: 8px; }
  .${P}-exercise .assess-head .score { font-size: 18px; padding: 2px 12px; }
  .${P}-exercise .metric { font-size: 12px; color: var(--muted); padding: 2px 8px; border-radius: 999px; background: rgba(255,255,255,.07); }
  .${P}-exercise .assess-words { font-size: 1.05em; line-height: 1.7; }
  .${P}-exercise .aw { padding: 1px 4px; border-radius: 6px; cursor: help; }
  .${P}-exercise .aw.good { color: #5ee39b; }
  .${P}-exercise .aw.wrong { color: #ff7b7b; background: rgba(255,123,123,.12); text-decoration: underline wavy rgba(255,123,123,.7); text-underline-offset: 4px; }
  .${P}-exercise .aw.missing { color: var(--muted); text-decoration: line-through; }
  .${P}-exercise .aw.unknown { color: var(--text); opacity: .7; }
  .${P}-exercise .assess-tips { margin-top: 8px; font-size: 13px; color: #ffd6a0; display: grid; gap: 2px; }
  .${P}-exercise .assess-note { margin-top: 6px; font-size: 12px; color: var(--muted); }
  .${P}-exercise .assess-warn { margin-top: 6px; font-size: 12px; color: #ffcf7a; }
  .${P}-exercise button { font: 13px Inter, system-ui, sans-serif; color: var(--text); background: rgba(255,255,255,.08); border: 1px solid var(--line); border-radius: 9px; padding: 5px 10px; cursor: pointer; }

  /* word card */
  .${P}-tip { --acc: ${ACCENTS.amber}; position: fixed; z-index: 2147483001; width: 340px; max-width: calc(100vw - 16px); padding: 14px 14px 12px;
    border-radius: 16px; background: rgba(24,25,29,.96); color: #f4f5f7; border: 1px solid rgba(255,255,255,.1);
    backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); box-shadow: 0 18px 50px rgba(0,0,0,.5);
    font: 14px/1.45 Inter, system-ui, 'Segoe UI', sans-serif; pointer-events: auto; text-align: left; }
  .${P}-tip .hd { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .${P}-tip .word { font-size: 19px; font-weight: 700; }
  .${P}-tip .ph { color: #a3a8b3; font-size: 13px; }
  .${P}-tip .gram { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: -2px 0 8px; font-size: 13px; color: #d5d8de; }
  .${P}-tip .gram .art { font-weight: 700; padding: 1px 7px; border-radius: 6px; }
  .${P}-tip .gram .art.m { background: rgba(98,182,255,.18); color: #8cc8ff; } .${P}-tip .gram .art.f { background: rgba(255,123,160,.18); color: #ff9cbc; }
  .${P}-tip .gram .art.n, .${P}-tip .gram .art.c { background: rgba(94,227,155,.16); color: #7ee7ae; }
  .${P}-tip .gram .muted { color: #a3a8b3; } .${P}-tip .gram button.lemma { all: unset; cursor: pointer; color: var(--acc, #ffc94d); text-decoration: underline dotted; }
  .${P}-tip .tr { font-size: 16px; margin: 6px 0 8px; color: #fff; }
  .${P}-tip .tr.loading { color: #a3a8b3; }
  .${P}-tip .senses { list-style: none; margin: 0 0 10px; padding: 0; font-size: 13px; color: #d5d8de; }
  .${P}-tip .senses li { margin: 4px 0; }
  .${P}-tip .pos { display: inline-block; font-size: 11px; padding: 0 6px; border-radius: 6px; margin-right: 6px; background: rgba(98,182,255,.16); color: #8cc8ff; }
  .${P}-tip .pos.verb { background: rgba(255,123,123,.16); color: #ff9c9c; } .${P}-tip .pos.adjective { background: rgba(94,227,155,.15); color: #7ee7ae; }
  .${P}-tip .pos.adverb { background: rgba(255,170,90,.16); color: #ffbe7d; } .${P}-tip .pos.phrase, .${P}-tip .pos.idiom { background: rgba(155,140,255,.18); color: #b9adff; }
  .${P}-tip .acts { display: flex; gap: 6px; flex-wrap: wrap; }
  .${P}-tip .acts button { display: inline-flex; align-items: center; gap: 5px; font: 13px Inter, system-ui, sans-serif; color: #f4f5f7; cursor: pointer;
    background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.1); border-radius: 9px; padding: 5px 9px; }
  .${P}-tip .acts button:hover { background: rgba(255,255,255,.12); }
  .${P}-tip .acts button.saved { background: var(--acc); color: #17130a; border-color: var(--acc); }
  .${P}-tip .acts svg { width: 15px; height: 15px; }
  .${P}-tip .links { margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,.08); font-size: 12px; display: flex; gap: 10px; flex-wrap: wrap; }
  .${P}-tip .links a { color: #a3a8b3; text-decoration: none; } .${P}-tip .links a:hover { color: var(--acc); }
  .${P}-tip .ai { margin-top: 10px; font-size: 13px; white-space: pre-wrap; color: #e1e3e8; background: rgba(255,255,255,.05); border-radius: 10px; padding: 8px 10px; }

  /* end-of-episode quiz */
  .${P}-quiz { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,.55); pointer-events: auto; }
  .${P}-quizbox { width: min(580px, 92%); max-height: 88%; overflow: auto; padding: 18px 22px 20px; border-radius: 18px; background: var(--glass-2);
    border: 1px solid var(--line); box-shadow: 0 18px 50px rgba(0,0,0,.5); font-size: 15px; text-align: center; }
  .${P}-quizbox .qhead { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 12px; margin-bottom: 12px; }
  .${P}-quizbox .qhead button { all: unset; cursor: pointer; font-size: 18px; color: var(--muted); padding: 0 4px; }
  .${P}-quizbox .qask { color: var(--muted); margin-bottom: 8px; }
  .${P}-quizbox .qword { font-size: 26px; font-weight: 700; margin-bottom: 4px; }
  .${P}-quizbox .qline { font-size: 19px; font-weight: 600; line-height: 1.4; margin-bottom: 4px; }
  .${P}-quizbox .qex { color: var(--muted); font-size: 13px; margin-bottom: 4px; min-height: 1em; }
  .${P}-quizbox .qex mark { background: var(--acc-soft); color: var(--text); border-radius: 3px; padding: 0 2px; }
  .${P}-quizbox .qmeaning { font-size: 19px; font-weight: 600; margin: 10px 0 2px; min-height: 1.3em; }
  .${P}-quizbox .qword .say { vertical-align: middle; padding: 4px 8px; } .${P}-quizbox .qword .say svg { width: 16px; height: 16px; }
  .${P}-quizbox .qbar { height: 4px; border-radius: 2px; background: rgba(255,255,255,.1); margin: 4px 0 14px; overflow: hidden; }
  .${P}-quizbox .qbar i { display: block; height: 100%; background: var(--acc); }
  .${P}-quizbox .qopts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 14px; }
  .${P}-quizbox .qopts button { font: 15px Inter, system-ui, sans-serif; color: var(--text); background: rgba(255,255,255,.06); border: 1px solid var(--line);
    border-radius: 11px; padding: 11px 10px; cursor: pointer; text-align: left; }
  .${P}-quizbox .qopts button:hover:not(:disabled) { border-color: var(--acc); }
  .${P}-quizbox .qopts button .k { color: var(--muted); font-size: 12px; margin-right: 6px; }
  .${P}-quizbox .qopts button.right { border-color: #5ee39b; background: rgba(94,227,155,.15); }
  .${P}-quizbox .qopts button.wrong { border-color: #ff7b7b; background: rgba(255,123,123,.15); }
  .${P}-quizbox .qnext { margin-top: 14px; display: flex; gap: 8px; justify-content: center; }
  .${P}-quizbox .qscore { font-size: 34px; font-weight: 800; color: var(--acc); margin: 4px 0; }
  .${P}-quizbox .qmissed { text-align: left; margin-top: 12px; }
  .${P}-quizbox .listen { padding: 12px 16px; border-radius: 999px; }
  .${P}-quizbox .listen svg { width: 30px; height: 30px; }
  .${P}-offer { position: absolute; left: 50%; bottom: calc(13% + 120px); transform: translateX(-50%); display: flex; gap: 10px; align-items: center;
    padding: 10px 12px 10px 16px; border-radius: 14px; background: var(--glass-2); border: 1px solid var(--line); box-shadow: 0 10px 30px rgba(0,0,0,.4);
    pointer-events: auto; font-size: 14px; white-space: nowrap; animation: ${P}-in .18s ease-out; }

  .${P}-toast { position: absolute; bottom: calc(13% + 120px); left: 50%; transform: translateX(-50%); background: var(--glass-2); color: var(--text);
    padding: 8px 14px; border-radius: 999px; font-size: 13px; pointer-events: none; border: 1px solid var(--line); box-shadow: 0 6px 20px rgba(0,0,0,.35);
    animation: ${P}-in .18s ease-out; }
  @keyframes ${P}-in { from { opacity: 0; transform: translate(-50%, 6px); } }
  `;
  document.documentElement.append(style);

  // ---------- DOM ----------
  function el(tag, className = '', text = '') {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  const root = el('div', `${P}-root`);
  const subs = el('div', `${P}-subs`);
  const card = el('div', `${P}-card`);
  const roman = el('div', `${P}-roman`);
  const orig = el('div', `${P}-orig`);
  const trans = el('div', `${P}-trans`);
  const exercise = el('div', `${P}-exercise`);
  // A click on the blurred translation of a guess reveals it at once.
  for (const line of [orig, trans]) {
    line.addEventListener('click', (e) => {
      if (!line.classList.contains(`${P}-guessing`)) return;
      e.stopPropagation();
      endGuess();
    });
  }
  // The save-sentence star sits right next to the line, like a bookmark on the subtitle itself.
  const origRow = el('div', `${P}-origrow`);
  const lineStar = el('button', `${P}-linestar`);
  lineStar.setAttribute('aria-label', 'Save this sentence · Alt+K');
  lineStar.title = 'Save this sentence · Alt+K';
  lineStar.append(icon('star'));
  lineStar.addEventListener('click', (e) => {
    e.stopPropagation();
    actions.saveLine();
  });
  origRow.append(orig, lineStar);
  card.append(roman, origRow, trans, exercise);
  subs.append(card);
  const bar = el('div', `${P}-bar`);
  const panel = el('div', `${P}-panel`);
  const tabs = el('div', `${P}-tabs`);
  const list = el('div', `${P}-list`);
  panel.append(tabs, list);
  root.append(subs, bar, panel);
  // "72% known · 18 to learn" (word states); a click opens the episode's words.
  const chip = el('button', `${P}-chip`);
  chip.style.display = 'none';
  chip.title = 'Words of this episode you already know · new words worth learning now (underlined in red)';
  chip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.panel) actions.panel();
    setTab('words');
  });
  bar.append(chip);
  const tip = el('div', `${P}-tip`);
  tip.style.display = 'none';

  const buttons = {};
  function iconButton(parent, name, tipText, fn, iconName = name) {
    const b = el('button', `${P}-ib`);
    b.dataset.tip = tipText;
    b.setAttribute('aria-label', tipText);
    b.append(icon(iconName));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    buttons[name] = b;
    parent.append(b);
    return b;
  }
  function group(...build) {
    const g = el('div', `${P}-group`);
    build.forEach((f) => f(g));
    bar.append(g);
    return g;
  }
  function textButton(parent, name, label, tipText, fn, className = `${P}-pill`) {
    const b = el('button', className, label);
    if (tipText) b.title = tipText;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    buttons[name] = b;
    parent.append(b);
    return b;
  }

  group(
    (g) => iconButton(g, 'prev', 'Previous line · Alt+A', () => actions.prev()),
    (g) => iconButton(g, 'replay', 'Replay line · Alt+S', () => actions.replay()),
    (g) => iconButton(g, 'missed', "Didn't catch it: replay slower and note the words · Alt+M", () => actions.missed()),
    (g) => iconButton(g, 'next', 'Next line · Alt+D', () => actions.next()),
  );
  group(
    (g) => iconButton(g, 'loop', 'Loop line · Alt+L', () => actions.loop()),
    (g) => iconButton(g, 'autoPause', 'Auto-pause: off · every line · i+1 lines · Alt+P', () => actions.autoPause()),
    (g) => iconButton(g, 'hoverPause', 'Pause while hovering the subtitle · Alt+H', () => actions.hoverPause()),
    (g) => iconButton(g, 'shadow', 'Shadowing mode: repeat each line out loud · Alt+R', () => actions.shadow()),
    (g) => iconButton(g, 'dictation', 'Dictation: type what you hear · Alt+X', () => actions.dictation()),
  );
  group(
    (g) => iconButton(g, 'trans', 'Translation: show · blur · hide · listening test · Alt+T', () => actions.trans()),
    (g) => iconButton(g, 'wordFollow', 'Highlight words as they are spoken · Alt+W', () => actions.wordFollow()),
    (g) => iconButton(g, 'settings', 'Subtitle settings', () => pop.classList.toggle('open')),
  );
  group(
    (g) => iconButton(g, 'bookmark', 'Watch later', () => actions.watchLater()),
    (g) => iconButton(g, 'grammar', 'Explain the grammar (AI) · Alt+G', () => actions.grammar()),
    (g) => iconButton(g, 'quiz', 'Episode quiz · Alt+Q', () => actions.quiz()),
    (g) => iconButton(g, 'export', 'Download bilingual subtitles (.srt)', () => actions.exportSrt()),
  );
  group(
    (g) => iconButton(g, 'panel', 'Transcript, words & AI · Alt+B', () => actions.panel()),
    (g) => iconButton(g, 'learn', 'Learning Center', () => env.openLearningCenter()),
    (g) => iconButton(g, 'off', 'Hide learning subtitles · Alt+C', () => actions.toggle()),
  );
  buttons.hoverPause.classList.add('on');

  // Settings popover: subtitle file, line mode, speed, size, position, sync, phrases.
  const pop = el('div', `${P}-pop`);
  bar.append(pop); // anchored to the toolbar's right edge so it never leaves the screen
  pop.addEventListener('click', (e) => e.stopPropagation());
  const sourceSel = document.createElement('select');
  const modeSeg = el('div', `${P}-seg`);
  const modeSel = { value: localStorage.getItem('sll-mode') || 'dual' };
  textButton(modeSeg, 'modeDual', 'Lines', 'One subtitle line at a time', () => setMode('dual'), '');
  textButton(modeSeg, 'modeSentences', 'Sentences', 'Join fragments into whole sentences', () => setMode('sentences'), '');
  const speedSel = document.createElement('select');
  for (const r of [0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5, 2]) speedSel.append(new Option(`${r}×`, String(r)));
  speedSel.value = '1';
  speedSel.addEventListener('change', () => state.video && (state.video.playbackRate = Number(speedSel.value)));
  const sizeSeg = el('div', `${P}-seg`);
  for (const [n, label] of [[1, 'S'], [2, 'M'], [3, 'L']]) textButton(sizeSeg, `size${n}`, label, '', () => actions.setSize(n), '');
  const liftSeg = el('div', `${P}-seg`);
  textButton(liftSeg, 'liftDown', 'Lower', 'Alt+↓', () => actions.lift(-3), '');
  textButton(liftSeg, 'liftUp', 'Higher', 'Alt+↑', () => actions.lift(3), '');
  const syncSeg = el('div', `${P}-seg`);
  textButton(syncSeg, 'syncMinus', '−0.25s', 'Subtitles earlier · Alt+,', () => actions.sync(-250), '');
  const syncVal = el('span', 'val', '0.00s');
  syncSeg.append(syncVal);
  textButton(syncSeg, 'syncPlus', '+0.25s', 'Subtitles later · Alt+.', () => actions.sync(250), '');
  const showSeg = el('div', `${P}-seg`);
  textButton(showSeg, 'showAll', 'All', 'Every subtitle line', () => actions.newOnly(false), '');
  textButton(showSeg, 'showNew', 'New words only', 'Only lines with a word you do not know yet · Alt+N', () => actions.newOnly(true), '');
  buttons.showAll.classList.toggle('on', !state.newOnly);
  buttons.showNew.classList.toggle('on', state.newOnly);
  const extraSeg = el('div', `${P}-seg`);
  textButton(extraSeg, 'phrases', 'Phrase highlights', 'Underline phrasal verbs and idioms', () => actions.phrases(), '');
  for (const [label, node] of [['Subtitle file', sourceSel], ['Line breaks', modeSeg], ['Show lines', showSeg], ['Speed', speedSel], ['Size', sizeSeg], ['Position', liftSeg], ['Sync', syncSeg], ['Extras', extraSeg]]) {
    pop.append(el('label', '', label), node);
  }

  const tabSeg = el('div', `${P}-seg tabsSeg`);
  textButton(tabSeg, 'tabTranscript', 'Transcript', 'All lines; click one to jump to it', () => setTab('transcript'), '');
  textButton(tabSeg, 'tabWords', 'Words', 'Words of this episode worth learning', () => setTab('words'), '');
  textButton(tabSeg, 'tabAi', 'AI', 'Summary, questions and grammar (Claude key)', () => setTab('ai'), '');
  tabs.append(tabSeg);
  textButton(tabs, 'follow', 'Follow', 'Keep the current line in view', () => buttons.follow.classList.toggle('on'));
  buttons.follow.classList.add('on');

  function setMode(mode) {
    modeSel.value = mode;
    localStorage.setItem('sll-mode', mode);
    buttons.modeDual.classList.toggle('on', mode === 'dual');
    buttons.modeSentences.classList.toggle('on', mode === 'sentences');
    loadTranscript();
  }
  buttons.modeDual.classList.toggle('on', modeSel.value === 'dual');
  buttons.modeSentences.classList.toggle('on', modeSel.value === 'sentences');
  sourceSel.addEventListener('change', () => loadTranscript());
  document.addEventListener('click', () => pop.classList.remove('open'));

  // ---------- helpers ----------
  function toast(msg, ms = 1600) {
    const t = el('div', `${P}-toast`, msg);
    root.append(t);
    setTimeout(() => t.remove(), ms);
  }

  function translate(q) {
    if (!translations.has(q)) {
      // A failed lookup is not remembered: hovering the word again tries again.
      const p = env.translate(q);
      p.catch(() => translations.get(q) === p && translations.delete(q));
      translations.set(q, p);
    }
    return translations.get(q);
  }

  const lang = () => state.settings?.learnIso || 'en';

  function tokenize(text) {
    if (typeof Intl.Segmenter === 'function') {
      return [...new Intl.Segmenter(lang(), { granularity: 'word' }).segment(text)].map((s) => ({ text: s.segment, word: s.isWordLike }));
    }
    return text.split(/([\p{L}\p{M}\p{N}'’-]+)/u).filter(Boolean).map((t) => ({ text: t, word: /[\p{L}\p{N}]/u.test(t) }));
  }

  function renderWords(target, text) {
    target.textContent = '';
    const phrases = state.phrases ? findPhrases(text, lang()) : [];
    let at = 0;
    const sounds = soundCueRanges(text);
    for (const tok of tokenize(text)) {
      const start = at;
      at += tok.text.length;
      if (!tok.word) {
        target.append(tok.text);
        continue;
      }
      const s = el('span', `${P}-w`, tok.text);
      s.dataset.word = tok.text;
      if (state.saved.has(tok.text.toLowerCase())) s.classList.add('saved');
      if (/(^|[.!?…:¿¡"«»—–-])\s*$/.test(text.slice(0, start))) s.dataset.ss = '1'; // starts a sentence (names test)
      if (inSoundCue(sounds, start)) s.dataset.sound = '1'; // "[door creaks]": hoverable, but not a word to learn
      paintWord(s);
      const phrase = phrases.find((p) => start >= p.start && start < p.end);
      if (phrase) {
        s.classList.add('inphrase');
        s.dataset.phrase = phrase.phrase;
      }
      target.append(s);
    }
  }

  // ---------- word states (src/word-states.js): new, learning, known, ignored; i+1 recommendations ----------
  function wsCtx() {
    const w = state.ws;
    if (!w || state.settings?.wordColors === false) return null;
    return { marks: w.marks, vocab: state.vocabMap, ranks: w.ranks, knownTop: w.knownTop, recommendTop: w.recommendTop, lang: lang() };
  }
  function paintWord(s) {
    s.classList.remove('st-known', 'st-learning', 'st-ignored', 'st-rec', 'st-ear');
    const ctx = wsCtx();
    if (!ctx) return;
    const token = cleanToken(s.dataset.word);
    const status = wordStatus(token.toLowerCase(), ctx);
    if (status !== 'new') s.classList.add(`st-${status}`);
    if ((status === 'known' || status === 'learning') && state.ws.ear?.[token.toLowerCase()]) s.classList.add('st-ear'); // missed by ear
    else if (s.dataset.sound !== '1' && isRecommended(token, status, { ...ctx, sentenceStart: s.dataset.ss === '1' })) s.classList.add('st-rec');
  }
  /** The toolbar chip: how much of this episode the learner knows, and how many words are worth learning in it. */
  function updateChip() {
    const ctx = wsCtx();
    const r = ctx && state.cues?.length ? comprehension(state.cues.map((c) => c.text), ctx) : null;
    if (!r || r.pct == null) return (chip.style.display = 'none');
    chip.style.display = '';
    chip.replaceChildren(el('b', '', `${r.pct}%`), ' known');
    if (r.toLearn) chip.append(' · ', el('span', 'rec', `${r.toLearn}`), ' to learn');
    offerPrep();
  }
  function repaintStates() {
    state.lineNew.clear();
    root.querySelectorAll(`.${P}-w`).forEach(paintWord);
    updateChip();
    if (state.panel && state.panelTab === 'words') renderPanel();
  }
  async function loadWordStates(withList = true) {
    try {
      const keep = !withList && state.ws?.ranks;
      const r = await env.wordStates?.(!keep);
      if (!r) return;
      const ranks = keep || buildRanks(r.frequency ? r.frequency.split('\n') : []);
      state.ws = { marks: r.marks || {}, ear: r.ear || {}, knownTop: r.knownTop ?? DEFAULT_KNOWN_TOP, recommendTop: r.recommendTop, ranks };
      repaintStates();
    } catch (err) {
      console.warn('[Language Learning] word states', err);
    }
  }
  async function setMark(word, status) {
    const key = word.toLowerCase();
    await env.markWord(key, status);
    if (!state.ws) return;
    if (status) state.ws.marks[key] = status;
    else delete state.ws.marks[key];
    repaintStates();
  }
  const statusOf = (word) => (wsCtx() ? wordStatus(cleanToken(word).toLowerCase(), wsCtx()) : '');

  function markSaved(word) {
    state.saved.add(word);
    state.savedNow.add(word);
    state.lineNew.clear();
    if (!state.vocabMap.has(word)) state.vocabMap.set(word, {});
    if (state.ws?.marks[word]) delete state.ws.marks[word]; // saving for study clears a known/ignored mark
    root.querySelectorAll(`.${P}-w`).forEach((s) => s.dataset.word.toLowerCase() === word && paintWord(s));
    updateChip();
    root.querySelectorAll(`.${P}-w`).forEach((s) => s.dataset.word.toLowerCase() === word && s.classList.add('saved'));
    if (state.panel && state.panelTab === 'words') renderPanel(); // the episode-words list hides saved words
  }
  /** Re-apply saved highlights and stars after the lists changed elsewhere (Learning Center, another tab). */
  function repaintSaved() {
    state.lineNew.clear();
    root.querySelectorAll(`.${P}-w`).forEach((s) => {
      s.classList.toggle('saved', state.saved.has(s.dataset.word.toLowerCase()));
      paintWord(s);
    });
    updateChip();
    paintStars();
    if (state.panel) renderPanel();
  }
  function markUnsaved(word) {
    state.saved.delete(word);
    state.vocabMap.delete(word);
    state.savedNow.delete(word);
    state.lineNew.clear();
    root.querySelectorAll(`.${P}-w`).forEach((s) => s.dataset.word.toLowerCase() === word && paintWord(s));
    updateChip();
    root.querySelectorAll(`.${P}-w`).forEach((s) => s.dataset.word.toLowerCase() === word && s.classList.remove('saved'));
    // A clip still waiting for its line must not bring the word back.
    for (let i = pendingClips.length - 1; i >= 0; i--) if (pendingClips[i].target.word === word) pendingClips.splice(i, 1);
    if (state.panel && state.panelTab === 'words') renderPanel();
  }

  let voices = [];
  if ('speechSynthesis' in window) {
    voices = speechSynthesis.getVoices();
    speechSynthesis.addEventListener?.('voiceschanged', () => (voices = speechSynthesis.getVoices()));
  }
  let audio = null;
  async function speak(text) {
    const want = lang() === 'iw' ? 'he' : lang();
    const voice = voices.find((v) => v.lang.toLowerCase().startsWith(want.split('-')[0].toLowerCase()));
    if (voice) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.9;
      speechSynthesis.speak(u);
      return;
    }
    try {
      audio?.pause();
      audio = new Audio(await env.tts(text));
      await audio.play();
    } catch {
      toast('Audio unavailable');
    }
  }

  // ---------- data ----------
  /** "Film (1994)" or "Series · S01E02 · Episode" (Cinemeta), falling back to the tab title without "Stremio -". */
  function mediaTitle() {
    return state.title || document.title.replace(/^\s*Stremio\s*[-–|]\s*/i, '').replace(/\s*[-–|]\s*Stremio.*$/i, '').trim() || state.key;
  }

  async function loadForVideo(info) {
    state.title = null;
    env.mediaTitle?.(info.type, info.id, info.videoId).then((t) => {
      if (state.key === `${info.type}/${info.videoId}`) state.title = t;
    }, () => {});
    stopListening();
    state.dictationIdx = -1;
    state.shadowIdx = -1;
    exercise.replaceChildren();
    state.cues = [];
    state.lineNew.clear();
    state.savedNow.clear();
    closeQuiz();
    closePrep();
    closeOffer();
    state.words = null;
    state.summary = null; // the AI tab belongs to the episode
    state.aiLog = [];
    setOn('bookmark', false);
    env.watchLater?.().then((list) => state.key === `${info.type}/${info.videoId}` && setOn('bookmark', list.some((x) => x.key === state.key)), () => {});
    state.shownIdx = -2;
    showCue(-1);
    renderPanel();
    sourceSel.replaceChildren();
    orig.textContent = 'Loading learning subtitles…';
    let sources;
    const key = state.key;
    try {
      sources = await env.sources(info.type, info.videoId);
      if (state.key !== key) return; // the learner moved on to another video meanwhile
    } catch (err) {
      if (state.key !== key) return;
      orig.textContent = `Learning subtitles: ${err.message}`;
      return;
    }
    if (!sources.length) {
      orig.textContent = '';
      toast('No subtitles found in the language you are learning', 4000);
      return;
    }
    sources.forEach((s, i) => sourceSel.append(new Option(s.label || `Sub #${i + 1}`, s.url)));
    const remembered = localStorage.getItem(`${P}-src-${state.key}`);
    if (remembered && sources.some((s) => s.url === remembered)) sourceSel.value = remembered;
    await loadTranscript();
  }

  async function loadTranscript() {
    const src = sourceSel.value;
    if (!src) return;
    if (src !== state.src) state.summary = null;
    state.src = src;
    state.words = null;
    // A pending dictation/shadowing answer refers to the old lines.
    stopListening();
    state.dictationIdx = -1;
    state.shadowIdx = -1;
    exercise.replaceChildren();
    localStorage.setItem(`${P}-src-${state.key}`, src);
    orig.textContent = 'Translating subtitles…';
    trans.textContent = '';
    let cues;
    try {
      cues = await env.transcript(src, modeSel.value);
    } catch (err) {
      if (src !== state.src) return; // another video or subtitle file meanwhile
      orig.textContent = `Learning subtitles: ${err.message}`;
      return;
    }
    if (src !== state.src || src !== sourceSel.value) return; // another video or subtitle file meanwhile
    if (/^en(-|$)/i.test(lang())) cues = cues.map((c) => ({ ...c, text: fixEnglishOcr(c.text) }));
    state.cues = cues;
    state.lineNew.clear();
    collectContexts();
    state.shownIdx = -2;
    state.lineIdx = -1;
    renderPanel();
    update();
    updateChip();
  }

  /**
   * Saved words that are said in this episode, in a line other than the one they were saved from: keep that line as
   * another context, so reviews show the word in more than one scene. Once per subtitle file, one line per word.
   */
  function collectContexts() {
    if (!env.addContexts || !state.saved.size || state.contextsFrom === state.src) return;
    state.contextsFrom = state.src;
    const items = [];
    const seen = new Set();
    for (const cue of state.cues) {
      for (const w of lineWords(cue.text, lang())) {
        if (seen.has(w.word) || !state.saved.has(w.word)) continue;
        const card = state.vocabMap.get(w.word) || {};
        const text = cue.text.replace(/\s*\n\s*/g, ' ').trim();
        if (text === card.context || card.contexts?.some((c) => c.text === text)) continue;
        seen.add(w.word);
        items.push({ word: w.word, context: text, source: mediaTitle() });
      }
    }
    if (items.length) env.addContexts(items).catch(() => {});
  }

  // ---------- side panel: transcript & episode words ----------
  function setTab(tab) {
    state.panelTab = tab;
    renderPanel();
  }

  function renderPanel() {
    buttons.tabTranscript.classList.toggle('on', state.panelTab === 'transcript');
    buttons.tabWords.classList.toggle('on', state.panelTab === 'words');
    buttons.tabAi.classList.toggle('on', state.panelTab === 'ai');
    buttons.follow.style.display = state.panelTab === 'transcript' ? '' : 'none';
    if (!state.panel) return;
    list.replaceChildren();
    if (state.panelTab === 'transcript') renderTranscript();
    else if (state.panelTab === 'words') renderEpisodeWords();
    else renderAi();
  }

  function renderAi() {
    const box = el('div', `${P}-ai`);

    box.append(el('h4', '', 'Ask about this episode'));
    const ask = el('form', `${P}-ask`);
    const q = el('input');
    q.placeholder = 'What does “get busy living” mean here?';
    q.addEventListener('keydown', (e) => e.stopPropagation());
    const go = el('button', `${P}-pill primary`, 'Ask');
    ask.append(q, go);
    ask.addEventListener('submit', async (e) => {
      e.preventDefault();
      const question = q.value.trim();
      if (!question || !state.src) return;
      go.disabled = true;
      go.textContent = '…';
      try {
        state.aiLog.unshift({ sentence: question, text: await env.aiAsk(question, state.src) });
      } catch (err) {
        toast(err.message, 5000);
      }
      renderPanel();
    });
    box.append(ask);

    const talk = el('button', `${P}-pill`, '🗣 Practise speaking about this episode (AI Talk)');
    talk.style.margin = '0 2px 4px';
    talk.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.src) env.openTalk(state.src, mediaTitle());
    });
    box.append(talk);

    box.append(el('h4', '', 'Episode summary'));
    if (state.summary) box.append(el('div', 'box', state.summary));
    else {
      const sum = el('button', `${P}-pill`, 'Summarize this episode');
      sum.style.margin = '0 2px';
      sum.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!state.src) return toast('No subtitles loaded');
        sum.disabled = true;
        sum.textContent = 'Summarizing…';
        try {
          state.summary = await env.aiSummary(state.src);
        } catch (err) {
          state.summary = null;
          toast(err.message, 5000);
        }
        renderPanel();
      });
      box.append(sum, el('div', 'muted', 'Overview, key moments and useful expressions.'));
    }

    box.append(el('h4', '', 'Answers & grammar'));
    if (!state.aiLog.length) box.append(el('div', 'muted', `Ask a question above, or press the sparkle button (${shortcutLabel('grammar')}) on a line to break down its grammar.`));
    for (const item of state.aiLog) {
      const block = el('div', 'box');
      block.append(el('b', '', item.sentence), item.text);
      box.append(block);
    }
    box.append(el('div', 'muted', 'AI features use your Claude API key (extension settings).'));
    list.append(box);
  }


  function fmt(ms) {
    const s = Math.max(0, Math.floor((ms + off()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function renderTranscript() {
    if (!state.cues.length) return list.append(el('div', `${P}-empty`, 'No transcript yet.'));
    state.cues.forEach((cue, i) => {
      const row = el('div', `${P}-row`);
      row.dataset.i = i;
      const o = el('span', 'o');
      renderWords(o, cue.text);
      const star = el('button', `${P}-rowstar${state.savedLines.has(cue.text) ? ' on' : ''}`);
      star.title = 'Save this sentence';
      star.append(icon('star'));
      star.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleSentence(i);
      });
      row.append(el('span', 't', fmt(cue.start)), star, o, el('span', 'tr', cue.translation));
      list.append(row);
    });
    highlightRow(true);
  }

  function highlightRow(force) {
    if (!state.panel || state.panelTab !== 'transcript') return;
    const current = list.querySelector(`.${P}-row.current`);
    const next = list.children[state.shownIdx];
    if (current === next && !force) return;
    current?.classList.remove('current');
    if (next) {
      next.classList.add('current');
      if (buttons.follow.classList.contains('on')) next.scrollIntoView({ block: 'center' });
    }
  }

  async function renderEpisodeWords() {
    if (!state.src) return list.append(el('div', `${P}-empty`, 'No subtitles loaded.'));
    if (!state.words) {
      list.append(el('div', `${P}-empty`, 'Finding the words of this episode…'));
      const src = state.src;
      try {
        const words = await env.episodeWords(src);
        if (src !== state.src) return; // another episode or subtitle file meanwhile
        state.words = words;
      } catch (err) {
        list.replaceChildren();
        return list.append(el('div', `${P}-empty`, `Could not list words: ${err.message}`));
      }
      if (state.panelTab !== 'words') return;
      list.replaceChildren();
    }
    // Known and ignored words leave the list; the ones worth learning now (i+1) come first.
    const ctx = wsCtx();
    const rec = (w) => Boolean(ctx) && isRecommended(w.word, 'new', ctx);
    const fresh = state.words
      .filter((w) => !state.saved.has(w.word) && !['known', 'ignored'].includes(statusOf(w.word)))
      .map((w) => ({ ...w, rec: rec(w) }))
      .sort((a, b) => b.rec - a.rec);
    if (!fresh.length) return list.append(el('div', `${P}-empty`, 'You saved or know every word on the list. 🎉'));
    const recCount = fresh.filter((w) => w.rec).length;
    list.append(
      el('div', `${P}-empty`, recCount
        ? `${fresh.length} words. The ${recCount} in red are common words you don't know yet: learn those first.`
        : `${fresh.length} words, most frequent first. Save the ones you don't know.`),
    );
    for (const w of fresh) {
      const row = el('div', `${P}-word`);
      const head = el('b', w.rec ? 'rec' : '', w.word);
      head.append(el('span', 'n', `  ${w.translation} · ${w.count}×`));
      const add = el('button', `${P}-pill`, '☆ Save');
      add.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (add.disabled) return;
        add.disabled = true; // before the wait: a double click saves once
        try {
          const saved = await env.save({ word: w.word, translation: w.translation, context: w.example, source: mediaTitle() });
          add.textContent = '★';
          add.classList.add('on');
          markSaved(saved.word);
        } catch (err) {
          add.disabled = false;
          toast(err.message, 4000);
        }
      });
      const listen = el('button', `${P}-pill`, '🔊');
      listen.addEventListener('click', (e) => {
        e.stopPropagation();
        speak(w.word);
      });
      const buttonsCell = el('span', 'acts');
      buttonsCell.append(listen, ' ', add);
      if (env.markWord && state.ws) {
        const knownBtn = el('button', `${P}-pill`, '✓');
        knownBtn.title = 'I know this word (hides it)';
        knownBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          setMark(w.word, 'known').catch((err) => toast(err.message, 4000));
        });
        buttonsCell.append(' ', knownBtn);
      }
      row.append(head, buttonsCell, el('div', 'ex', w.example));
      list.append(row);
    }
  }

  list.addEventListener('click', (e) => {
    if (e.target.closest(`.${P}-w`) || hasSelection()) return;
    const row = e.target.closest(`.${P}-row`);
    if (row) goTo(Number(row.dataset.i));
  });

  // ---------- playback sync ----------
  const nowMs = () => (state.video ? state.video.currentTime * 1000 : 0);

  function cueIndexAt(t) {
    let lo = 0;
    let hi = state.cues.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (state.cues[mid].start + off() <= t) {
        best = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return best;
  }

  const inside = (i, t) => {
    const c = state.cues[i];
    return c && t >= c.start + off() && t < c.end + off();
  };

  function showCue(i) {
    if (i === state.shownIdx) return;
    state.shownIdx = i;
    endGuess();
    const cue = state.cues[i];
    const translated = cue ? cue.translation : '';
    roman.textContent = cue?.roman && state.settings?.showRomanization !== false && !state.dictation ? cue.roman : '';
    if (state.dictation && cue) {
      // Dictation hides the line until the learner has typed it.
      orig.textContent = cue.text.replace(/[\p{L}\p{N}]/gu, '•');
      trans.textContent = '';
      highlightRow(false);
      paintStars();
      return;
    }
    // "Translation above" only moves the translation line up: each line keeps its role (and the blur, hide and
    // listening modes, word follow and guess that target it).
    const first = Boolean(state.settings?.translationFirst);
    if ((card.firstChild === trans) !== first) {
      if (first) card.prepend(trans);
      else origRow.after(trans);
    }
    renderWords(orig, cue ? cue.text : '');
    trans.textContent = translated;
    highlightRow(false);
    paintStars();
  }

  function update() {
    const v = state.video;
    if (!v || !state.cues.length || !state.enabled) return;
    if (env.suspended?.()) return; // an ad is playing: its times are not the video's
    if (state.prepOffered !== state.src) offerPrep(); // the chip may have been ready before the video was
    restoreSpeed(nowMs());
    const pending = state.dictationIdx >= 0 ? state.dictationIdx : state.shadowIdx;
    if (pending >= 0) {
      // Waiting for the learner's answer. Hearing the line again stays inside it; once playback has clearly moved on
      // (the site's own play button, the seek bar) the prompt is dropped and the overlay follows the video again.
      const asked = state.cues[pending];
      const at = nowMs();
      const away = !asked || at > asked.end + off() + 1500 || at < asked.start + off() - 1000;
      if (v.paused || !away) return;
      dropPendingExercise();
    }
    const t = nowMs();
    if (state.lineIdx >= 0 && !inside(state.lineIdx, t)) {
      const line = state.cues[state.lineIdx];
      const justEnded = t >= line.end + off() && t < line.end + off() + 600;
      if (justEnded && state.loop) {
        seek(v, (line.start + off()) / 1000);
        return;
      }
      if (justEnded && state.dictation) {
        const ended = state.lineIdx;
        state.lineIdx = -1;
        askDictation(ended);
        return;
      }
      if (justEnded && state.shadowing) {
        const ended = state.lineIdx;
        state.lineIdx = -1;
        askShadow(ended);
        return;
      }
      if (justEnded && !v.paused && pausesAfter(state.lineIdx)) {
        v.pause();
        if (state.autoPause === 'i1') startGuess(state.lineIdx);
        state.lineIdx = -1;
        return;
      }
      state.lineIdx = -1;
    }
    const i = cueIndexAt(t);
    if (i >= 0 && inside(i, t)) state.lineIdx = i;
    const near = i >= 0 && t < state.cues[i].end + off() + 2500 ? i : -1;
    showCue(near >= 0 && !shownByFilter(near) ? -1 : near);
    if (state.wordFollow && !state.dictation) followWord(t);
    offerQuizAtEnd(t);
  }

  // ---------- playing by what the learner knows: new-words-only lines, i+1 auto-pause ----------
  /** The new words of a line (cached per cue), or null when word states are unavailable (colours off, still loading). */
  function newWordsOf(i) {
    const ctx = wsCtx();
    if (!ctx || !state.cues[i]) return null;
    if (!state.lineNew.has(i)) state.lineNew.set(i, lineNewWords(state.cues[i].text, ctx));
    return state.lineNew.get(i);
  }
  /** "New words only" hides the lines the learner fully knows; exercises and missing states show everything. */
  function shownByFilter(i) {
    if (!state.newOnly || state.dictation || state.shadowing) return true;
    const fresh = newWordsOf(i);
    return !fresh || fresh.length > 0;
  }
  // Guess before reveal: at an i+1 pause the new word is marked and the translation stays blurred for a few
  // seconds (or until a click), so the learner tries to work the meaning out from the scene first.
  const GUESS_MS = 3000;
  let guessTimer = null;
  function startGuess(i) {
    const word = newWordsOf(i)?.[0];
    if (!word) return;
    const words = orig;
    const meaning = trans;
    const span = [...words.querySelectorAll(`.${P}-w`)].find((s) => cleanToken(s.dataset.word).toLowerCase() === word);
    span?.classList.add('guess');
    if (meaning.textContent) meaning.classList.add(`${P}-guessing`);
    toast(`i+1 · what does “${word}” mean? Guess before the translation shows`, GUESS_MS);
    clearTimeout(guessTimer);
    guessTimer = setTimeout(endGuess, GUESS_MS);
  }
  function endGuess() {
    clearTimeout(guessTimer);
    root.querySelectorAll(`.${P}-guessing`).forEach((e) => e.classList.remove(`${P}-guessing`));
    root.querySelectorAll(`.${P}-w.guess`).forEach((e) => e.classList.remove('guess'));
  }
  function pausesAfter(i) {
    if (state.autoPause === 'off' || !shownByFilter(i)) return false;
    if (state.autoPause === 'all') return true;
    return newWordsOf(i)?.length === 1;
  }

  // ---------- end-of-episode quiz (src/quiz.js) ----------
  const quizEl = el('div', `${P}-quiz`);
  quizEl.style.display = 'none';
  quizEl.addEventListener('click', (e) => e.stopPropagation());
  const offerEl = el('div', `${P}-offer`);
  offerEl.style.display = 'none';
  root.append(quizEl, offerEl);
  let offerTimer = null;

  // ---------- prepare the episode (coverage boost, src/word-states.js) ----------
  /** Near the start of an episode, offer to learn the few words that lift comprehension the most (once per file). */
  function offerPrep() {
    const ctx = wsCtx();
    const v = state.video;
    if (!ctx || !state.src || state.prepOffered === state.src || state.prep || state.quiz || !v || v.currentTime > 120) return;
    const boost = coverageBoost(state.cues.map((c) => c.text), ctx);
    state.prepOffered = state.src;
    if (boost.words.length < 3) return;
    // In a whole film a few words move the percentage little, so the offer counts how often they are said.
    offerEl.replaceChildren(el('span', '', `Before you watch: ${boost.words.length} words you don't know well yet are said ${boost.said} times in this episode · learn them first?`));
    const go = el('button', `${P}-pill primary`, 'Prepare');
    go.addEventListener('click', (e) => {
      e.stopPropagation();
      openPrep(boost);
    });
    const later = el('button', `${P}-pill`, 'Skip');
    later.addEventListener('click', (e) => {
      e.stopPropagation();
      closeOffer();
    });
    offerEl.append(go, later);
    offerEl.style.display = '';
    clearTimeout(offerTimer);
    offerTimer = setTimeout(closeOffer, 30000);
  }

  function openPrep(boost) {
    closeOffer();
    closeQuiz();
    state.video?.pause();
    // Opens at once: a word without a translation here gets one when its meaning is shown.
    const known = new Map((state.words || []).map((w) => [w.word, w.translation]));
    const words = boost.words.map((w) => ({ ...w, translation: known.get(w.word) || state.vocabMap.get(w.word)?.translation || '' }));
    state.prep = { words, i: 0, revealed: false, before: boost.pct, after: boost.after, said: boost.said, saved: 0 };
    renderPrep();
  }
  function closePrep() {
    if (!state.prep) return;
    state.prep = null;
    quizEl.style.display = 'none';
    quizEl.replaceChildren();
  }

  /** The example line with the word marked. */
  function markedLine(text, word) {
    const box = el('div', 'qex');
    const at = text.toLowerCase().indexOf(word);
    if (at < 0) return (box.textContent = text), box;
    box.append(text.slice(0, at), el('mark', '', text.slice(at, at + word.length)), text.slice(at + word.length));
    return box;
  }

  async function renderPrep() {
    const p = state.prep;
    if (!p) return;
    quizEl.replaceChildren();
    quizEl.style.display = '';
    const box = el('div', `${P}-quizbox`);
    quizEl.append(box);
    const head = el('div', 'qhead');
    const close = el('button', '', '×');
    close.title = 'Close (Esc)';
    close.addEventListener('click', closePrep);
    if (p.i >= p.words.length) {
      head.append(el('span', '', 'Prepare the episode'), close);
      const play = el('button', `${P}-pill primary`, 'Play ⏎');
      play.addEventListener('click', () => {
        closePrep();
        state.video?.play();
      });
      const nav = el('div', 'qnext');
      nav.append(play);
      const gain = p.after > p.before ? ` · ${p.before}% → ${p.after}% of the words` : '';
      const saved = p.saved ? ` ${p.saved} saved to your reviews.` : '';
      box.append(head, el('div', 'qscore', 'Ready'), el('div', 'qask', `${p.words.length} words, said ${p.said} times in this episode${gain}.${saved} Listen for them as you watch.`), nav);
      return;
    }
    const w = p.words[p.i];
    head.append(el('span', '', `Prepare the episode · ${p.i + 1} of ${p.words.length}`), close);
    const bar = el('div', 'qbar');
    const fill = el('i');
    fill.style.width = `${(p.i / p.words.length) * 100}%`;
    bar.append(fill);
    const word = el('div', 'qword', w.token);
    const play = el('button', `${P}-pill say`);
    play.title = 'Listen';
    play.append(icon('speak'));
    play.addEventListener('click', () => speak(w.token));
    word.append(' ', play);
    box.append(head, bar, word, el('div', 'qask', `said ${w.count} times in this episode`), markedLine(w.example, w.word));
    const meaning = el('div', 'qmeaning', p.revealed ? w.translation || '(no translation)' : '');
    box.append(meaning);
    const nav = el('div', 'qnext');
    if (!p.revealed) {
      const show = el('button', `${P}-pill primary`, 'Show meaning ⏎');
      show.addEventListener('click', revealPrep);
      nav.append(show);
    } else {
      const saved = state.saved.has(w.word);
      const keep = el('button', `${P}-pill primary`, saved ? 'Next ⏎' : '★ Save to review ⏎');
      keep.addEventListener('click', () => prepAnswer('save'));
      const knowIt = el('button', `${P}-pill`, 'I know it · K');
      knowIt.addEventListener('click', () => prepAnswer('known'));
      const skip = el('button', `${P}-pill`, 'Skip · →');
      skip.addEventListener('click', () => prepAnswer('skip'));
      nav.append(keep, knowIt, skip);
    }
    box.append(nav);
  }
  async function revealPrep() {
    const p = state.prep;
    if (!p || p.revealed || p.i >= p.words.length) return;
    p.revealed = true;
    const w = p.words[p.i];
    renderPrep();
    speak(w.token);
    if (!w.translation) {
      try {
        w.translation = await env.translate(w.token);
        if (state.prep === p && p.words[p.i] === w) renderPrep();
      } catch {}
    }
  }
  /** save: into the reviews (the word becomes "learning"); known: marked known; skip: nothing. */
  async function prepAnswer(action) {
    const p = state.prep;
    if (!p || !p.revealed || p.i >= p.words.length) return;
    const w = p.words[p.i];
    p.i++;
    p.revealed = false;
    renderPrep();
    try {
      if (action === 'known') await setMark(w.word, 'known');
      else if (action === 'save' && !state.saved.has(w.word)) {
        const entry = await env.save({ word: w.word, translation: w.translation, context: w.example, source: mediaTitle(), videoKey: state.key });
        markSaved(entry.word);
        p.saved++;
        if (p.i >= p.words.length) renderPrep();
      }
    } catch (err) {
      toast(err.message, 4000);
    }
  }
  /** Keys while preparing: Enter/Space shows the meaning then saves, K known, → skip, Esc closes. */
  function prepKey(e) {
    const p = state.prep;
    if (e.key === 'Escape') {
      closePrep();
      return true;
    }
    if (p.i >= p.words.length) {
      if (e.key === 'Enter' || e.key === ' ') {
        closePrep();
        state.video?.play();
        return true;
      }
      return false;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (p.revealed) prepAnswer('save');
      else revealPrep();
      return true;
    }
    if (p.revealed && e.code === 'KeyK') return prepAnswer('known'), true;
    if (p.revealed && e.key === 'ArrowRight') return prepAnswer('skip'), true;
    return false;
  }

  // ---------- "Didn't catch it": replay the line slower and note the words missed by ear ----------
  let slowUntil = -1; // cue end (ms) after which the speed goes back to the chosen one
  function missedLine() {
    const v = state.video;
    if (!v || !state.cues.length) return;
    // The line being said, or the one that just ended (the learner reacts after it).
    let i = state.lineIdx >= 0 ? state.lineIdx : state.shownIdx >= 0 ? state.shownIdx : cueIndexAt(nowMs());
    if (i < 0) return;
    const cue = state.cues[i];
    const ctx = wsCtx();
    const words = ctx ? earGapWords(cue.text, ctx) : [];
    v.playbackRate = Math.min(Number(speedSel.value), 0.75);
    slowUntil = cue.end;
    goTo(i);
    if (!words.length) return toast('Replaying slower', 2000);
    toast(`Replaying slower · noted by ear: ${words.slice(0, 4).join(', ')}${words.length > 4 ? '…' : ''}`, 3500);
    if (state.ws) {
      state.ws.ear = noteEarGaps(state.ws.ear || {}, words, { line: cue.text, source: mediaTitle() });
      root.querySelectorAll(`.${P}-w`).forEach(paintWord);
    }
    env.missedLine?.(words, cue.text, mediaTitle())?.catch?.(() => {});
  }
  /** After the slow replay, back to the learner's speed. */
  function restoreSpeed(t) {
    if (slowUntil < 0 || t < slowUntil + off() + 300) return;
    slowUntil = -1;
    if (state.video) state.video.playbackRate = Number(speedSel.value);
  }

  /** Once the last line of the episode has been said, offer the quiz (once per subtitle file). */
  function offerQuizAtEnd(t) {
    if (state.quiz || !state.src || state.quizOffered === state.src || state.cues.length < 20) return;
    if (t < state.cues[state.cues.length - 1].end + off() + 4000) return;
    state.quizOffered = state.src;
    offerEl.replaceChildren(el('span', '', 'Episode done · test yourself on its words?'));
    const go = el('button', `${P}-pill primary`, 'Start quiz');
    go.addEventListener('click', (e) => {
      e.stopPropagation();
      openQuiz();
    });
    const later = el('button', `${P}-pill`, 'Not now');
    later.addEventListener('click', (e) => {
      e.stopPropagation();
      closeOffer();
    });
    offerEl.append(go, later);
    offerEl.style.display = '';
    clearTimeout(offerTimer);
    offerTimer = setTimeout(closeOffer, 25000);
  }
  function closeOffer() {
    clearTimeout(offerTimer);
    offerEl.style.display = 'none';
  }

  /**
   * Words to ask about, most useful first: saved while watching, saved and still learning, i+1, other new words.
   * The episode word list leaves saved words out, so those come from the vocabulary book, with a line of this episode.
   */
  function quizTargets() {
    const ctx = wsCtx();
    const said = new Map(); // word said in this episode → the first line it was said in
    for (const cue of state.cues) for (const w of lineWords(cue.text, lang())) if (!said.has(w.word)) said.set(w.word, cue.text);
    const fromBook = (word) => {
      const card = state.vocabMap.get(word) || {};
      return { word, translation: card.translation || '', example: said.get(word) || card.context || '' };
    };
    const savedHere = [...state.saved].filter((w) => said.has(w) && (state.savedNow.has(w) || statusOf(w) !== 'known'));
    savedHere.sort((a, b) => state.savedNow.has(b) - state.savedNow.has(a));
    const priority = (w) => {
      const status = statusOf(w.word);
      if (state.saved.has(w.word) || status === 'known' || status === 'ignored') return 9;
      return ctx && isRecommended(w.word, 'new', ctx) ? 2 : 3;
    };
    const fresh = state.words.map((w) => ({ ...w, p: priority(w) })).filter((w) => w.p < 9).sort((a, b) => a.p - b.p);
    return [...savedHere.map(fromBook), ...fresh];
  }

  async function openQuiz() {
    closeOffer();
    closePrep();
    if (!state.src) return toast('No subtitles loaded');
    state.video?.pause();
    if (!state.words) {
      toast('Preparing the quiz…');
      const src = state.src;
      try {
        const words = await env.episodeWords(src);
        if (src !== state.src) return;
        state.words = words;
      } catch (err) {
        return toast(`Quiz: ${err.message}`, 4000);
      }
    }
    const targets = quizTargets();
    const questions = buildQuiz(targets, [...state.words, ...targets], { count: 8 });
    if (questions.length < 3) return toast('Not enough new words in this episode for a quiz', 4000);
    state.quiz = { questions, choices: [], i: 0 };
    renderQuiz();
  }
  function closeQuiz() {
    if (!state.quiz) return;
    state.quiz = null;
    quizEl.style.display = 'none';
    quizEl.replaceChildren();
  }

  function quizHead(text) {
    const head = el('div', 'qhead');
    const close = el('button', '', '×');
    close.title = 'Close (Esc)';
    close.addEventListener('click', closeQuiz);
    head.append(el('span', '', text), close);
    return head;
  }

  function renderQuiz() {
    const q = state.quiz;
    if (!q) return;
    quizEl.replaceChildren();
    quizEl.style.display = '';
    const box = el('div', `${P}-quizbox`);
    quizEl.append(box);
    if (q.i >= q.questions.length) return renderQuizScore(box);
    const item = q.questions[q.i];
    box.append(quizHead(`Episode quiz · ${q.i + 1} of ${q.questions.length}`));
    if (item.kind === 'meaning') {
      box.append(el('div', 'qask', 'What does this word mean?'), el('div', 'qword', item.word), el('div', 'qex', item.example));
    } else if (item.kind === 'cloze') {
      box.append(el('div', 'qask', 'Which word completes the line?'), el('div', 'qline', item.prompt), el('div', 'qex', ''));
    } else {
      const play = el('button', `${P}-pill listen`);
      play.title = 'Play again';
      play.append(icon('speak'));
      play.addEventListener('click', () => speak(item.word));
      box.append(el('div', 'qask', 'Which word do you hear?'), play, el('div', 'qex', ''));
      speak(item.word);
    }
    const opts = el('div', 'qopts');
    item.options.forEach((option, k) => {
      const b = el('button');
      b.append(el('span', 'k', String(k + 1)), option);
      b.addEventListener('click', () => answerQuiz(k));
      opts.append(b);
    });
    box.append(opts, el('div', 'qnext'));
  }

  function answerQuiz(k) {
    const q = state.quiz;
    if (!q || q.i >= q.questions.length || q.choices.length > q.i) return;
    const item = q.questions[q.i];
    q.choices.push(item.options[k]);
    const right = isRightAnswer(item, item.options[k]);
    const box = quizEl.firstChild;
    box.querySelectorAll('.qopts button').forEach((b, j) => {
      b.disabled = true;
      if (isRightAnswer(item, item.options[j])) b.classList.add('right');
      else if (j === k) b.classList.add('wrong');
    });
    // After answering, show what the question hid: the line for meaning, the word and its meaning otherwise.
    const ex = box.querySelector('.qex');
    if (item.kind !== 'meaning') ex.textContent = [item.word, item.translation].filter(Boolean).join(' — ') + (item.kind === 'listen' && item.example ? ` · ${item.example}` : '');
    else if (item.translation) ex.textContent = `${item.translation} · ${item.example}`;
    const next = el('button', `${P}-pill primary`, q.i + 1 < q.questions.length ? 'Next ⏎' : 'See score ⏎');
    next.addEventListener('click', nextQuestion);
    box.querySelector('.qnext').append(next);
    if (!right) speak(item.word);
  }
  function nextQuestion() {
    const q = state.quiz;
    if (!q || q.choices.length <= q.i) return;
    q.i++;
    renderQuiz();
  }

  function renderQuizScore(box) {
    const q = state.quiz;
    const { right, total, missed } = quizScore(q.questions, q.choices);
    box.append(quizHead('Episode quiz'), el('div', 'qscore', `${right} / ${total}`));
    const pct = right / total;
    box.append(el('div', 'qask', pct === 1 ? 'Perfect! 🎉' : pct >= 0.7 ? 'Well done. Review the ones you missed:' : 'Keep going. These are worth saving:'));
    if (missed.length) {
      const listEl = el('div', 'qmissed');
      for (const m of missed) {
        const row = el('div', `${P}-word`);
        const head = el('b', '', m.word);
        if (m.translation) head.append(el('span', 'n', `  ${m.translation}`));
        const acts = el('span', 'acts');
        const listen = el('button', `${P}-pill`, '🔊');
        listen.addEventListener('click', () => speak(m.word));
        acts.append(listen);
        if (!state.saved.has(m.word.toLowerCase())) {
          const add = el('button', `${P}-pill`, '☆ Save');
          add.addEventListener('click', async () => {
            if (add.disabled) return;
            add.disabled = true;
            try {
              const saved = await env.save({ word: m.word, translation: m.translation, context: m.example, source: mediaTitle() });
              add.textContent = '★';
              add.classList.add('on');
              markSaved(saved.word);
            } catch (err) {
              add.disabled = false;
              toast(err.message, 4000);
            }
          });
          acts.append(' ', add);
        }
        row.append(head, acts, el('div', 'ex', m.example || ''));
        listEl.append(row);
      }
      box.append(listEl);
    }
    const nav = el('div', 'qnext');
    const again = el('button', `${P}-pill`, 'New quiz');
    again.addEventListener('click', () => {
      closeQuiz();
      openQuiz();
    });
    const done = el('button', `${P}-pill primary`, 'Done');
    done.addEventListener('click', closeQuiz);
    nav.append(again, done);
    box.append(nav);
  }

  /** Keys while the quiz is open: 1–4 answer, Enter goes on, Esc closes. True when the key was the quiz's. */
  function quizKey(e) {
    if (e.key === 'Escape') {
      closeQuiz();
      return true;
    }
    if (e.key === 'Enter') {
      if (state.quiz.i >= state.quiz.questions.length) closeQuiz();
      else nextQuestion();
      return true;
    }
    const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code || '') || /^([1-4])$/.exec(e.key || '');
    if (digit) {
      answerQuiz(Number(digit[1]) - 1);
      return true;
    }
    return e.key === ' '; // Space would play the video behind the quiz
  }

  /** A dictation or shadowing prompt the learner walked away from (another line, a click in the transcript). */
  function dropPendingExercise() {
    if (state.dictationIdx < 0 && state.shadowIdx < 0) return;
    stopListening();
    state.dictationIdx = -1;
    state.shadowIdx = -1;
    exercise.replaceChildren();
  }

  function goTo(i) {
    const v = state.video;
    if (!v || !state.cues.length) return;
    dropPendingExercise();
    i = Math.max(0, Math.min(state.cues.length - 1, i));
    seek(v, (state.cues[i].start + off()) / 1000 + 0.01);
    state.lineIdx = i;
    showCue(i);
    v.play();
  }

  const setOn = (name, on) => buttons[name].classList.toggle('on', on);

  const actions = {
    prev() {
      const i = cueIndexAt(nowMs());
      const deep = i >= 0 && nowMs() - (state.cues[i].start + off()) > 1200;
      goTo(deep ? i : i - 1);
    },
    next: () => goTo(cueIndexAt(nowMs()) + 1),
    replay: () => goTo(Math.max(0, cueIndexAt(nowMs()))),
    missed: () => missedLine(),
    loop() {
      state.loop = !state.loop;
      setOn('loop', state.loop);
      toast(`Loop ${state.loop ? 'on' : 'off'}`);
    },
    autoPause() {
      const order = ['off', 'all', 'i1'];
      state.autoPause = order[(order.indexOf(state.autoPause) + 1) % order.length];
      setOn('autoPause', state.autoPause !== 'off');
      buttons.autoPause.classList.toggle('i1', state.autoPause === 'i1');
      if (state.autoPause === 'i1' && !wsCtx()) toast('Auto-pause on i+1 lines needs word colours (Words in the extension popup)', 4000);
      else toast({ off: 'Auto-pause off', all: 'Auto-pause after every line', i1: 'Auto-pause after i+1 lines (exactly one new word)' }[state.autoPause], 2500);
    },
    newOnly(on = !state.newOnly) {
      state.newOnly = on;
      localStorage.setItem('sll-newonly', on ? '1' : '0');
      buttons.showAll.classList.toggle('on', !on);
      buttons.showNew.classList.toggle('on', on);
      state.shownIdx = -2;
      update();
      if (on && !wsCtx()) toast('Showing every line: "new words only" needs word colours (Words in the extension popup)', 4000);
      else toast(on ? 'Showing only lines with new words' : 'Showing every line', 2500);
    },
    quiz: () => (state.quiz ? closeQuiz() : openQuiz()),
    hoverPause() {
      state.hoverPause = !state.hoverPause;
      setOn('hoverPause', state.hoverPause);
      toast(`Hover-pause ${state.hoverPause ? 'on' : 'off'}`);
    },
    trans() {
      state.transMode = (state.transMode + 1) % 4;
      root.classList.toggle(`${P}-blur`, state.transMode === 1);
      root.classList.toggle(`${P}-hide`, state.transMode === 2);
      root.classList.toggle(`${P}-listen`, state.transMode === 3);
      setOn('trans', state.transMode !== 0);
      toast(['Translation shown', `Translation blurred (hover, or hold ${shortcutLabel('peek')}, to reveal)`, `Translation hidden (hold ${shortcutLabel('peek')} to peek)`, `Listening test: original hidden, translation as a hint (hold ${shortcutLabel('peek')} to peek)`][state.transMode], 3000);
    },
    sync(d) {
      state.offset += d;
      state.shownIdx = -2;
      update();
      syncVal.textContent = `${state.offset > 0 ? '+' : ''}${(state.offset / 1000).toFixed(2)}s`;
      toast(`Subtitle sync ${syncVal.textContent}`);
    },
    panel() {
      state.panel = !state.panel;
      root.classList.toggle(`${P}-panel-open`, state.panel);
      setOn('panel', state.panel);
      renderPanel();
    },
    toggle() {
      state.enabled = !state.enabled;
      subs.style.display = state.enabled ? '' : 'none';
      toast(state.enabled ? 'Learning subtitles on' : `Learning subtitles off (${shortcutLabel('toggle')} to show)`);
    },
    speed(step) {
      speedSel.selectedIndex = Math.max(0, Math.min(speedSel.options.length - 1, speedSel.selectedIndex + step));
      if (state.video) state.video.playbackRate = Number(speedSel.value);
      toast(`Speed ${speedSel.value}×`);
    },
    size(step) {
      actions.setSize(((state.size - 1 + step + 3) % 3) + 1);
    },
    setSize(n) {
      state.size = n;
      localStorage.setItem('sll-size', state.size);
      applyStyle();
      toast(['Small', 'Medium', 'Large'][state.size - 1] + ' subtitles');
    },
    phrases() {
      state.phrases = !state.phrases;
      localStorage.setItem('sll-phrases', state.phrases ? '1' : '0');
      applyStyle();
      state.shownIdx = -2;
      update();
      if (state.panel) renderPanel();
      toast(`Phrase highlights ${state.phrases ? 'on' : 'off'}`);
    },
    async watchLater() {
      // A second press takes the video off the list.
      if (buttons.bookmark?.classList.contains('on') && env.removeWatchLater) {
        await env.removeWatchLater(state.key);
        setOn('bookmark', false);
        return toast('Removed from Watch later');
      }
      const cue = state.cues[state.shownIdx];
      await env.saveWatchLater({
        key: state.key,
        title: mediaTitle(),
        url: env.resumeUrl?.(Math.floor(state.video?.currentTime || 0)) || location.href,
        at: Math.floor(state.video?.currentTime || 0),
        line: cue?.text || '',
      });
      setOn('bookmark', true);
      toast('Added to Watch later 🔖');
    },
    lift(step) {
      state.lift = Math.max(2, Math.min(80, state.lift + step));
      localStorage.setItem('sll-lift', state.lift);
      applyStyle();
    },
    wordFollow() {
      state.wordFollow = !state.wordFollow;
      setOn('wordFollow', state.wordFollow);
      if (!state.wordFollow) orig.querySelectorAll(`.${P}-w.now`).forEach((s) => s.classList.remove('now'));
      toast(`Word-by-word highlight ${state.wordFollow ? 'on' : 'off'}`);
    },
    saveLine: () => toggleSentence(state.shownIdx),
    async grammar() {
      const cue = state.cues[state.shownIdx];
      if (!cue) return toast('No line on screen');
      state.video?.pause();
      toast('Asking the AI tutor…', 2500);
      try {
        const text = await env.aiGrammar(cue.text);
        state.aiLog.unshift({ sentence: cue.text, text });
        if (!state.panel) actions.panel();
        setTab('ai');
      } catch (err) {
        toast(err.message, 5000);
      }
    },
    async exportSrt() {
      if (!state.src) return toast('No subtitles loaded');
      const srt = await env.exportSrt(state.src, modeSel.value);
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip' }));
      a.download = `${state.key.replace(/[^\w-]+/g, '_')}.bilingual.srt`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    shadow: () => setExercise(state.shadowing ? null : 'shadowing'),
    dictation: () => setExercise(state.dictation ? null : 'dictation'),
  };

  /** Save the sentence at cue index i, or remove it when it is already saved. */
  const linesInFlight = new Set();
  async function toggleSentence(i) {
    const cue = state.cues[i];
    if (!cue) return toast('No line on screen');
    if (linesInFlight.has(cue.text)) return; // still saving (the audio can take a moment)
    linesInFlight.add(cue.text);
    try {
      await toggleSentenceNow(cue);
    } catch (err) {
      toast(err.message, 4000);
    }
    linesInFlight.delete(cue.text);
    paintStars();
  }
  async function toggleSentenceNow(cue) {
    if (state.savedLines.has(cue.text)) {
      await env.removeSentence(cue.text);
      state.savedLines.delete(cue.text);
      for (let i = pendingClips.length - 1; i >= 0; i--) if (pendingClips[i].target.text === cue.text) pendingClips.splice(i, 1);
      toast('Removed from your sentences');
    } else {
      const { clip: audio, why, pending } = await clipForCue(cue);
      await env.saveSentence({ text: cue.text, translation: cue.translation, source: mediaTitle(), start: cue.start, videoKey: state.key, audio });
      state.savedLines.add(cue.text);
      if (pending) attachLater(cue, { text: cue.text });
      if (audio) toast('Saved to your sentences ★ (with the original audio)');
      else if (pending) toast('Saved to your sentences ★ · the original audio is added when the line finishes playing', 3000);
      else toast(`Saved to your sentences ★ · no original audio: ${why}`, 6000);
    }
    paintStars();
  }

  // ---------- original audio: the last 45 s of the video's sound, kept in memory for clips ----------
  const audioTap = { ring: null, video: null, ctx: null, failed: false, tabRecording: false, hinted: false };
  // Cross-origin streams (Stremio's streaming server, debrid links) cannot be read by the page; the extension then
  // records the whole tab by wall-clock time, and this log says when each moment of the film was playing.
  const playLog = createPlayLog();
  env.onTabAudio?.((recording) => {
    audioTap.tabRecording = recording;
    if (recording) toast('Recording the original audio for the lines you save 🎙', 3500);
  });
  function logPlayback(video) {
    const note = () => {
      if (state.video !== video) return;
      playLog.record(Date.now() / 1000, video.currentTime, !video.paused && !video.seeking && !video.ended);
      attachPending(video);
    };
    for (const ev of ['timeupdate', 'play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting']) video.addEventListener(ev, note);
    playLog.clear();
  }

  function startAudioTap(video) {
    if (audioTap.video === video || audioTap.failed) return;
    try {
      const stream = (video.captureStream || video.mozCaptureStream)?.call(video);
      if (!stream) throw new Error('captureStream unavailable');
      const ctx = audioTap.ctx || new AudioContext();
      audioTap.ctx = ctx;
      const ring = createAudioRing({ sampleRate: ctx.sampleRate, seconds: 45 });
      const connect = () => {
        if (!stream.getAudioTracks().length || audioTap.video !== video) return;
        const source = ctx.createMediaStreamSource(stream);
        const processor = ctx.createScriptProcessor(4096, 2, 1);
        const mute = ctx.createGain();
        mute.gain.value = 0; // record only; the sound the learner hears is untouched
        processor.onaudioprocess = (e) => {
          if (video.paused || video.seeking) return;
          const input = e.inputBuffer;
          const mono = new Float32Array(input.length);
          for (let c = 0; c < input.numberOfChannels; c++) {
            const data = input.getChannelData(c);
            for (let i = 0; i < data.length; i++) mono[i] += data[i] / input.numberOfChannels;
          }
          ring.push(mono, video.currentTime);
        };
        source.connect(processor);
        processor.connect(mute);
        mute.connect(ctx.destination);
      };
      audioTap.video = video;
      audioTap.ring = ring;
      audioTap.stream = stream;
      if (stream.getAudioTracks().length) connect();
      else stream.addEventListener('addtrack', connect, { once: true });
      const resume = () => ctx.state === 'suspended' && ctx.resume().catch(() => {});
      video.addEventListener('play', resume);
      document.addEventListener('pointerdown', resume, { once: true, capture: true });
      document.addEventListener('keydown', resume, { once: true, capture: true });
      resume();
    } catch (err) {
      audioTap.failed = true; // e.g. a browser that refuses to capture this video: clips are simply skipped
      console.info('[Language Learning] original audio clips unavailable:', err.message);
    }
  }

  /**
   * A line's original audio: { clip } (base64 WAV, 16 kHz mono) or { why } saying why there is none.
   * First from the page's own capture of the video, else from the extension's recording of the tab.
   */
  async function clipForCue(cue) {
    if (!cue) return { why: 'no line' };
    // A little slack at both edges, but never into the neighbouring lines (back-to-back dialogue).
    const i = state.cues.indexOf(cue);
    const prevEnd = i > 0 ? state.cues[i - 1].end : -Infinity;
    const nextStart = i >= 0 && i < state.cues.length - 1 ? state.cues[i + 1].start : Infinity;
    const from = (Math.max(cue.start - 150, Math.min(cue.start, prevEnd + 30)) + off()) / 1000;
    const to = (Math.min(cue.end + 250, Math.max(cue.end, nextStart - 30)) + off()) / 1000;
    const samples = audioTap.ring?.extract(from, to);
    if (samples) {
      const wav = encodeWav(resample(samples, audioTap.ring.sampleRate, 16000), 16000);
      let binary = '';
      for (let i = 0; i < wav.length; i += 0x8000) binary += String.fromCharCode(...wav.subarray(i, i + 0x8000));
      return { clip: btoa(binary) };
    }
    // Saved while the line is still playing (or paused in the middle, e.g. hovering a word): its end has not been
    // heard yet. The audio is attached once it has been.
    const now = state.video?.currentTime ?? 0;
    if (now < to && now > from - 1) return { pending: true, why: 'the line has not finished playing' };
    const page = audioTap.failed ? 'page capture blocked' : audioTap.ring?.span() ? 'page capture silent' : 'page capture idle';
    if (!env.tabClip) return { why: page };
    const segments = playLog.segments(from, to);
    if (!segments) return { why: 'this line was not played in the last 2 minutes (play it again, then save)' };
    let res;
    try {
      res = await env.tabClip(segments);
    } catch (err) {
      res = { why: err.message };
    }
    if (!res?.clip) console.info('[Language Learning] no original audio:', page, '·', res?.why, { from, to, segments });
    // The page cannot hear this video (cross-origin stream, DRM) and the tab is not being recorded: say how, once.
    if (!res?.clip && !audioTap.tabRecording && !audioTap.hinted) {
      audioTap.hinted = true;
      toast('To keep the original sound of saved lines, open the extension popup and press Record (or Alt+Shift+A).', 6000);
    }
    return res?.clip ? { clip: res.clip } : { why: res?.why || 'the tab is not being recorded (open the popup and press Record, or Alt+Shift+A)' };
  }

  // Words and lines saved before their line finished playing, waiting for its audio.
  const pendingClips = [];
  function attachLater(cue, target) {
    if (env.attachAudio) pendingClips.push({ cue, target, until: Date.now() + 5 * 60000, busy: false });
  }
  function attachPending(video) {
    for (const p of [...pendingClips]) {
      const start = (p.cue.start + off()) / 1000;
      const end = (p.cue.end + off()) / 1000;
      const drop = () => pendingClips.includes(p) && pendingClips.splice(pendingClips.indexOf(p), 1);
      if (Date.now() > p.until || video.currentTime < start - 30) {
        drop();
        continue;
      }
      // Once the end of the line has been played (and recorded), attach it.
      if (p.busy || video.currentTime < end + 0.6) continue;
      p.busy = true;
      clipForCue(p.cue).then(({ clip, why }) => {
        drop();
        if (clip) env.attachAudio(p.target, clip).then((ok) => ok && toast('Original audio added 🎙')).catch(() => {});
        else console.info('[Language Learning] no original audio for a saved line:', why);
      });
    }
  }

  // Dev page only: lets tests check that clips really carry sound.
  env.exposeDebug?.({ video: () => state.video, offset: () => off(), clipSeconds: (from, to) => { const x = audioTap.ring?.extract(from, to); return x ? { seconds: x.length / audioTap.ring.sampleRate, peak: Math.max(...x.subarray(0, 48000).map(Math.abs)) } : null; }, tapFailed: () => audioTap.failed, saveFakeLine: async (start, end) => { const cue = { start, end, text: 'test ' + start }; const r = await clipForCue(cue); if (r.pending) attachLater(cue, { text: cue.text }); return { pending: Boolean(r.pending), clip: Boolean(r.clip), why: r.why }; }, showTip: (word, x, y, ctx = '') => showTip(word, x, y, ctx), info: () => ({ ctx: audioTap.ctx?.state, tracks: audioTap.stream?.getAudioTracks().length, attached: Boolean(audioTap.video) }) });

  /** Reflect saved sentences on the caption star and on transcript rows. */
  function paintStars() {
    const cue = state.cues[state.shownIdx];
    lineStar.style.display = cue && !state.dictation ? '' : 'none';
    lineStar.classList.toggle('on', Boolean(cue && state.savedLines.has(cue.text)));
    list.querySelectorAll(`.${P}-row`).forEach((row) => {
      const c = state.cues[Number(row.dataset.i)];
      row.querySelector(`.${P}-rowstar`)?.classList.toggle('on', Boolean(c && state.savedLines.has(c.text)));
    });
  }

  /** Which engine will score shadowing, in words the learner can act on. */
  function shadowEngineLabel() {
    const s = state.settings || {};
    if (s.pronounceEnabled && !state.pronounceServerDown) return `OpenPronounce (${s.openPronounceUrl || 'local server'})`;
    if (s.pronounceEnabled && state.pronounceServerDown) return 'browser recognition (OpenPronounce server was not reachable)';
    if (s.pronounceEngine === 'openpronounce') return `browser recognition (OpenPronounce does not support ${s.learnName || 'this language'})`;
    return 'browser speech recognition';
  }

  /** Line-by-line practice: 'dictation', 'shadowing' or null. Only one at a time; off clears everything it showed. */
  function setExercise(mode) {
    stopListening();
    if (mode && state.loop) {
      state.loop = false; // looping a line would never let the exercise ask
      setOn('loop', false);
    }
    state.dictation = mode === 'dictation';
    state.shadowing = mode === 'shadowing';
    state.dictationIdx = -1;
    state.shadowIdx = -1;
    exercise.replaceChildren();
    setOn('dictation', state.dictation);
    setOn('shadow', state.shadowing);
    state.shownIdx = -2; // repaint the line (dictation masks it)
    update();
    toast(
      mode === 'dictation' ? 'Dictation: after each line, type what you heard and press Enter'
        : mode === 'shadowing' ? `Shadowing: after each line, repeat it out loud · scoring: ${shadowEngineLabel()}`
          : 'Practice mode off',
    );
  }

  /** The learner's shortcuts (Learning Center → Settings) over the defaults. */
  const playerShortcuts = () => resolveShortcuts(PLAYER_SHORTCUTS, state.settings?.shortcuts?.player);
  const shortcutLabel = (id) => keyLabel(playerShortcuts()[id]);
  const SHORTCUT_FOR_BUTTON = {
    prev: 'prev', replay: 'replay', missed: 'missed', next: 'next', loop: 'loop', autoPause: 'autoPause', hoverPause: 'hoverPause', shadow: 'shadow',
    dictation: 'dictation', trans: 'trans', wordFollow: 'wordFollow', grammar: 'grammar', panel: 'panel', off: 'toggle',
    liftDown: 'liftDown', liftUp: 'liftUp', syncMinus: 'syncMinus', syncPlus: 'syncPlus', quiz: 'quiz', showNew: 'newOnly',
  };
  /** Tooltips show the current shortcut. */
  function refreshShortcutTitles() {
    const map = playerShortcuts();
    const withKey = (base, id) => (map[id] ? `${base} · ${keyLabel(map[id])}` : base);
    for (const [name, id] of Object.entries(SHORTCUT_FOR_BUTTON)) {
      const b = buttons[name];
      if (!b) continue;
      if (b.dataset.base === undefined) b.dataset.base = (b.dataset.tip ?? b.title ?? '').replace(/(^| · )Alt\+.*$/, '') || b.textContent;
      const text = withKey(b.dataset.base, id);
      if ('tip' in b.dataset) {
        b.dataset.tip = text;
        b.setAttribute('aria-label', text);
      } else b.title = text;
    }
    lineStar.title = withKey('Save this sentence', 'saveLine');
    lineStar.setAttribute('aria-label', lineStar.title);
  }

  state.phrases = localStorage.getItem('sll-phrases') !== '0';
  function applyStyle() {
    refreshShortcutTitles();
    root.classList.remove(`${P}-size-1`, `${P}-size-3`);
    if (state.size !== 2) root.classList.add(`${P}-size-${state.size}`);
    subs.style.bottom = `${state.lift}%`;
    for (const n of [1, 2, 3]) buttons[`size${n}`].classList.toggle('on', state.size === n);
    buttons.phrases.classList.toggle('on', Boolean(state.phrases));
    const accent = ACCENTS[state.settings?.accent] || ACCENTS.amber;
    root.style.setProperty('--acc', accent);
    tip.style.setProperty('--acc', accent);
  }
  applyStyle();

  // ---------- exercises: shadowing (speech) and dictation (typing) ----------
  function showResult(result, heard) {
    exercise.replaceChildren();
    exercise.append(el('span', 'score', `${result.score}%`));
    for (const w of result.words) exercise.append(el('span', w.ok ? 'ok' : 'bad', w.word), ' ');
    if (heard !== undefined) exercise.append(el('div', '', `Heard: “${heard}”`));
  }

  // Speech recognition wants a full locale for some languages (on-device packs are per locale).
  const SPEECH_LOCALE = { en: 'en-US', pt: 'pt-BR', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', ru: 'ru-RU', iw: 'he-IL', nl: 'nl-NL', pl: 'pl-PL', tr: 'tr-TR', hi: 'hi-IN' };
  const speechLocale = () => SPEECH_LOCALE[lang()] || lang();
  let shadowMode = localStorage.getItem('sll-shadow-mode') || 'cloud'; // cloud → local → record

  /**
   * Shadowing mode (like dictation): each line plays, the video pauses when it ends, and the learner
   * repeats it out loud for a word-by-word score. Enter continues, "Again" replays the line.
   * Browsers without Google's speech service (Brave, some Chromium builds) fail with "network";
   * then we try Chrome's on-device recognition, and finally fall back to record-and-compare.
   */
  let listening = null; // { stop() } for the recognition or recording in progress

  function stopListening() {
    listening?.stop();
    listening = null;
  }

  function askShadow(i) {
    if (!state.cues[i]) return;
    state.shadowIdx = i;
    state.video?.pause();
    listen(state.cues[i], i);
  }

  function continueShadow() {
    stopListening();
    state.shadowIdx = -1;
    exercise.replaceChildren();
    state.video?.play();
  }

  function replayShadow(i) {
    stopListening();
    state.shadowIdx = -1;
    exercise.replaceChildren();
    goTo(i); // the line plays again and, when it ends, the learner is asked again
  }

  /** Buttons under the result: Again (replay the line) and Continue (Enter). */
  function shadowControls(i, extra = []) {
    const row = el('div');
    row.style.marginTop = '8px';
    const again = el('button', '', '↺ Again');
    again.onclick = (e) => {
      e.stopPropagation();
      replayShadow(i);
    };
    const next = el('button', '', 'Continue ⏎');
    next.onclick = (e) => {
      e.stopPropagation();
      continueShadow();
    };
    for (const b of [...extra, again, next]) {
      b.style.marginRight = '6px';
      row.append(b);
    }
    exercise.append(row);
  }

  async function listen(cue, i) {
    stopListening();
    if (state.settings?.pronounceEnabled && !state.pronounceServerDown) return assessWithServer(cue, i);
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition || shadowMode === 'record') return recordAndCompare(cue, i);
    const rec = new Recognition();
    rec.lang = speechLocale();
    rec.interimResults = false;
    if (shadowMode === 'local') {
      const ok = await prepareOnDevice(Recognition);
      if (state.shadowIdx !== i) return; // turned off or moved on while preparing
      if (!ok) return switchShadowMode('record', cue, i, 'On-device speech recognition is not available in this browser.');
      rec.processLocally = true;
    }
    let cancelled = false;
    listening = {
      stop: () => {
        cancelled = true;
        rec.abort();
      },
    };
    exercise.replaceChildren();
    exercise.append(el('b', '', '🎤 Your turn: '), 'repeat the line');
    rec.onresult = (ev) => {
      const said = ev.results[0][0].transcript;
      showResult(checkAnswer(cue.text, said), said);
      shadowControls(i);
    };
    rec.onerror = (ev) => {
      if (cancelled || ev.error === 'aborted') return;
      if (ev.error === 'network' || ev.error === 'service-not-allowed' || ev.error === 'language-not-supported') {
        return switchShadowMode(shadowMode === 'cloud' ? 'local' : 'record', cue, i, `Speech service unavailable (${ev.error}).`);
      }
      exercise.replaceChildren();
      exercise.append(
        ev.error === 'not-allowed' ? 'Allow microphone access for this site to practice speaking.'
          : ev.error === 'no-speech' ? 'No speech heard.'
            : `Speech recognition: ${ev.error}`,
      );
      shadowControls(i);
    };
    try {
      rec.start();
    } catch (err) {
      switchShadowMode('record', cue, i, err.message);
    }
  }

  function switchShadowMode(mode, cue, i, reason) {
    shadowMode = mode;
    localStorage.setItem('sll-shadow-mode', mode);
    toast(mode === 'local' ? `${reason} Trying on-device recognition…` : `${reason} Switching to record & compare.`, 3500);
    if (state.shadowIdx === i) listen(cue, i);
  }

  async function prepareOnDevice(Recognition) {
    if (typeof Recognition.available !== 'function') return false;
    const opts = { langs: [speechLocale()], processLocally: true };
    try {
      const status = await Recognition.available(opts);
      if (status === 'available') return true;
      if (status === 'downloadable' || status === 'downloading') {
        exercise.textContent = 'Downloading the speech pack for this language (first time only)…';
        return Boolean(await Recognition.install(opts));
      }
    } catch {
      /* fall through */
    }
    return false;
  }

  function playOriginal(cue) {
    const v = state.video;
    if (!v) return;
    seek(v, (cue.start + off()) / 1000);
    const stop = () => {
      if (v.currentTime * 1000 >= cue.end + off()) {
        v.pause();
        v.removeEventListener('timeupdate', stop);
      }
    };
    v.addEventListener('timeupdate', stop);
    v.play();
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /**
   * OpenPronounce (local server): record the learner, send audio + sentence, show phoneme-level results:
   * overall / accuracy / fluency / prosody, each word scored, wrong sounds (expected vs heard), skipped words.
   */
  async function assessWithServer(cue, i) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      exercise.replaceChildren();
      exercise.append('Allow microphone access for this site to practice speaking.');
      shadowControls(i);
      return;
    }
    const release = () => stream.getTracks().forEach((t) => t.stop());
    if (state.shadowIdx !== i) return release();
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    let cancelled = false;
    listening = {
      stop: () => {
        cancelled = true;
        if (recorder.state === 'recording') recorder.stop();
        release();
      },
    };
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const seconds = Math.min(15, Math.max(2.5, (cue.end - cue.start) / 1000 + 2));
    exercise.replaceChildren();
    const done = el('button', '', 'Done ✓');
    done.onclick = (e) => {
      e.stopPropagation();
      if (recorder.state === 'recording') recorder.stop();
    };
    exercise.append(el('b', '', '🔴 Your turn: '), 'repeat the line  ', done);
    recorder.onstop = async () => {
      release();
      if (cancelled) return;
      listening = null;
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      const url = URL.createObjectURL(blob);
      exercise.replaceChildren();
      exercise.append('Scoring your pronunciation…');
      let result;
      try {
        result = await env.pronounce(await blobToBase64(blob), blob.type, cue.text);
      } catch (err) {
        if (state.shadowIdx !== i) return;
        state.pronounceServerDown = true; // until the page is reloaded
        toast(`${err.message}. Using the browser's speech recognition instead.`, 5000);
        return listen(cue, i);
      }
      if (state.shadowIdx !== i) return;
      renderAssessment(result);
      const playMe = el('button', '', '▶ Me');
      playMe.onclick = (e) => {
        e.stopPropagation();
        new Audio(url).play();
      };
      const original = el('button', '', '▶ Original');
      original.onclick = (e) => {
        e.stopPropagation();
        playOriginal(cue);
      };
      shadowControls(i, [original, playMe]);
    };
    recorder.start();
    setTimeout(() => recorder.state === 'recording' && recorder.stop(), seconds * 1000);
  }

  function renderAssessment(r) {
    exercise.replaceChildren();
    const box = el('div', 'assess');
    const head = el('div', 'assess-head');
    head.append(el('span', 'score', `${r.score ?? '–'}`));
    for (const [label, value] of [['Accuracy', r.accuracy], ['Fluency', r.fluency], ['Prosody', r.prosody]]) {
      if (value !== null && value !== undefined) head.append(el('span', 'metric', `${label} ${value}`));
    }
    box.append(head);
    const words = el('div', 'assess-words');
    for (const w of r.words) {
      const span = el('span', `aw ${w.status}`, w.word);
      if (w.status === 'wrong') {
        const phones = w.wrongPhones.map((p) => `/${p.expected}/ → ${p.heard ? `/${p.heard}/` : 'nothing'}`).join(', ');
        span.title = `${w.score}% · expected /${w.sounds.expected}/, heard /${w.sounds.heard}/${phones ? ` · ${phones}` : ''}`;
      } else if (w.status === 'missing') span.title = 'Not said';
      else if (w.status === 'good') span.title = `${w.score}%`;
      else span.title = 'Not in the dictionary — not scored';
      words.append(span, ' ');
    }
    box.append(words);
    const wrong = r.words.filter((w) => w.status === 'wrong');
    if (wrong.length) {
      const tips = el('div', 'assess-tips');
      for (const w of wrong.slice(0, 3)) {
        const p = w.wrongPhones[0];
        tips.append(el('div', '', p ? `“${w.word}”: say /${p.expected}/, not ${p.heard ? `/${p.heard}/` : 'nothing'} — /${w.sounds.expected}/` : `“${w.word}”: /${w.sounds.expected}/ (you said /${w.sounds.heard}/)`));
      }
      box.append(tips);
    }
    if (r.extra.length) box.append(el('div', 'assess-note', `Extra sounds${r.extra[0].after ? ` after “${r.extra[0].after}”` : ''}: /${r.extra[0].heard}/`));
    if (!r.reliable && r.reasons.length) box.append(el('div', 'assess-warn', `⚠ ${r.reasons.join(' · ')} — the score may not be accurate`));
    exercise.append(box);
  }

  /** No speech recognition: record the learner, then play original vs. recording to compare by ear. */
  async function recordAndCompare(cue, i) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      exercise.replaceChildren();
      exercise.append('Allow microphone access for this site to practice speaking.');
      shadowControls(i);
      return;
    }
    const release = () => stream.getTracks().forEach((t) => t.stop());
    if (state.shadowIdx !== i) return release(); // turned off while asking for the microphone
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    let cancelled = false;
    listening = {
      stop: () => {
        cancelled = true;
        if (recorder.state === 'recording') recorder.stop();
        release();
      },
    };
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const seconds = Math.min(15, Math.max(2, (cue.end - cue.start) / 1000 + 1.5));
    exercise.replaceChildren();
    exercise.append(el('b', '', '🔴 Recording… '), 'repeat the line');
    recorder.onstop = () => {
      release();
      if (cancelled) return;
      listening = null;
      const url = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
      exercise.replaceChildren();
      exercise.append(el('div', '', 'Compare by ear (no speech scoring in this browser):'));
      const playOriginal = el('button', '', '▶ Original');
      playOriginal.onclick = (e) => {
        e.stopPropagation();
        const v = state.video;
        if (!v) return;
        seek(v, (cue.start + off()) / 1000);
        const stop = () => {
          if (v.currentTime * 1000 >= cue.end + off()) {
            v.pause();
            v.removeEventListener('timeupdate', stop);
          }
        };
        v.addEventListener('timeupdate', stop);
        v.play();
      };
      const playMine = el('button', '', '▶ Me');
      playMine.onclick = (e) => {
        e.stopPropagation();
        new Audio(url).play();
      };
      shadowControls(i, [playOriginal, playMine]);
    };
    recorder.start();
    setTimeout(() => recorder.state === 'recording' && recorder.stop(), seconds * 1000);
  }

  function askDictation(i) {
    state.dictationIdx = i;
    state.video?.pause();
    exercise.replaceChildren();
    const input = document.createElement('input');
    input.placeholder = 'Type what you heard, then Enter (Esc to replay)';
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        // Replay the line and ask again when it ends.
        state.dictationIdx = -1;
        exercise.replaceChildren();
        goTo(i);
        return;
      }
      if (e.key !== 'Enter') return;
      if (input.dataset.checked) {
        state.dictationIdx = -1;
        exercise.replaceChildren();
        state.shownIdx = -2;
        state.video?.play();
        return;
      }
      const cue = state.cues[i];
      showResult(checkAnswer(cue.text, input.value));
      exercise.append(el('div', '', cue.translation));
      input.dataset.checked = '1';
      input.placeholder = 'Enter to continue';
      input.value = '';
      exercise.append(input);
      input.focus();
    });
    exercise.append(input);
    setTimeout(() => input.focus(), 0);
  }

  // Word-by-word highlight: spread the line's duration over its words by length.
  function followWord(t) {
    const cue = state.cues[state.shownIdx];
    const spans = orig.querySelectorAll(`.${P}-w`);
    if (!cue || !spans.length) return;
    const progress = (t - (cue.start + off())) / Math.max(1, cue.end - cue.start);
    const total = [...spans].reduce((n, s) => n + s.textContent.length, 0);
    let acc = 0;
    let current = -1;
    spans.forEach((s, k) => {
      if (progress * total >= acc) current = k;
      acc += s.textContent.length;
    });
    spans.forEach((s, k) => s.classList.toggle('now', k === current && progress <= 1));
  }

  // On window, capture phase: the earliest point a page script can see a key, before Stremio's own handlers.
  window.addEventListener(
    'keydown',
    (e) => {
      // Shadowing: Enter moves on to the next line once the learner has repeated this one.
      if (e.key === 'Enter' && !e.altKey && state.shadowIdx >= 0 && !e.target.matches?.('input, textarea')) {
        e.preventDefault();
        e.stopPropagation();
        continueShadow();
        return;
      }
      const typing = e.target.matches?.('input, textarea, select') || e.target.isContentEditable;
      if (state.prep && !e.altKey && !e.ctrlKey && !e.metaKey && (!typing || e.key === 'Escape') && prepKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (state.quiz && !e.altKey && !e.ctrlKey && !e.metaKey && (!typing || e.key === 'Escape') && quizKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!state.video || e.target.matches?.('input, textarea, select') || e.target.isContentEditable) return;
      // Shortcuts are configurable in the Learning Center (Settings).
      const map = playerShortcuts();
      const id = matchShortcut(map, e);
      if (id === 'peek') {
        e.preventDefault();
        e.stopPropagation();
        if (!peekCombo) {
          peekCombo = map.peek;
          root.classList.add(`${P}-peek`);
        }
        return;
      }
      // A held key repeats: only the stepping actions (speed, size, position, sync) follow it.
      if (e.repeat && id && !REPEATABLE.has(id)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const fn = id && SHORTCUT_ACTIONS[id];
      if (fn) {
        e.preventDefault();
        e.stopPropagation();
        fn();
      }
    },
    true,
  );

  // Hold-to-peek: the combo that is down right now, released on its keyup (or when the window loses focus).
  let peekCombo = null;
  const endPeek = () => {
    peekCombo = null;
    root.classList.remove(`${P}-peek`);
  };
  window.addEventListener('keyup', (e) => peekCombo && releasesShortcut(peekCombo, e) && endPeek(), true);
  window.addEventListener('blur', () => peekCombo && endPeek());
  document.addEventListener('visibilitychange', () => peekCombo && endPeek());
  const REPEATABLE = new Set(['syncMinus', 'syncPlus', 'slower', 'faster', 'bigger', 'smaller', 'liftUp', 'liftDown']);

  const SHORTCUT_ACTIONS = {
    prev: actions.prev, replay: actions.replay, missed: actions.missed, next: actions.next, loop: actions.loop, autoPause: actions.autoPause,
    hoverPause: actions.hoverPause, trans: actions.trans, toggle: actions.toggle, panel: actions.panel,
    wordFollow: actions.wordFollow, saveLine: actions.saveLine, shadow: actions.shadow, dictation: actions.dictation, grammar: actions.grammar,
    newOnly: () => actions.newOnly(), quiz: actions.quiz,
    syncMinus: () => actions.sync(-250), syncPlus: () => actions.sync(250),
    slower: () => actions.speed(-1), faster: () => actions.speed(1),
    bigger: () => actions.size(1), smaller: () => actions.size(-1),
    liftUp: () => actions.lift(3), liftDown: () => actions.lift(-3),
  };

  // ---------- hover / select to translate ----------
  let hoverTimer = null;
  let hideTimer = null;
  let tipText = null;

  function placeTip(x, y) {
    const r = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(Math.max(8, x - r.width / 2), innerWidth - r.width - 8)}px`;
    tip.style.top = `${y - r.height - 12 < 8 ? y + 24 : y - r.height - 12}px`;
  }

  /** The line under the word, plus its neighbours, so dictionary/AI answers fit the scene. */
  function contextFor(node) {
    const row = node?.closest?.(`.${P}-row`);
    const i = row ? Number(row.dataset.i) : state.shownIdx;
    return state.cues[i]?.text || '';
  }
  function widerContext(i) {
    return [state.cues[i - 1]?.text, state.cues[i]?.text, state.cues[i + 1]?.text].filter(Boolean).join(' ');
  }

  function actionButton(iconName, label, className = '') {
    const b = el('button', className);
    b.append(icon(iconName), label);
    return b;
  }

  async function showTip(text, x, y, context, phrase) {
    clearTimeout(hideTimer);
    tipText = text;
    tip.replaceChildren();
    tip.style.display = 'block';
    const isSaved = state.saved.has(text.toLowerCase());
    const hd = el('div', 'hd');
    hd.append(el('span', 'word', text));
    const tr = el('div', 'tr loading', 'Translating…');
    const acts = el('div', 'acts');
    const save = actionButton('star', isSaved ? 'Saved' : 'Save', isSaved ? 'saved' : '');
    const listen = actionButton('speak', 'Listen');
    const explain = actionButton('sparkle', 'Explain');
    acts.append(save, listen, explain);
    // Word states: "I know this one" / "not vocabulary" (names, interjections). A second click clears the mark.
    if (env.markWord && state.ws && !/\s/.test(text)) {
      const mark = state.ws.marks[cleanToken(text).toLowerCase()];
      const known = actionButton('known', 'Known', mark === 'known' ? 'saved' : '');
      const ignore = actionButton('ignore', 'Ignore', mark === 'ignored' ? 'saved' : '');
      known.title = statusOf(text) === 'known' && mark !== 'known' ? 'You already know it (flashcard or level)' : 'I know this word: no colour, counts as known';
      ignore.title = 'Not vocabulary (a name, a sound): no colour, left out of the % known';
      const toggle = (b, other, status) => async (e) => {
        e.stopPropagation();
        const on = b.classList.contains('saved');
        try {
          await setMark(cleanToken(text), on ? null : status);
          b.classList.toggle('saved', !on);
          other.classList.remove('saved');
        } catch (err) {
          toast(err.message, 4000);
        }
      };
      known.onclick = toggle(known, ignore, 'known');
      ignore.onclick = toggle(ignore, known, 'ignored');
      acts.append(known, ignore);
    }
    if (phrase && phrase.toLowerCase() !== text.toLowerCase()) {
      const ph = actionButton('talk', phrase);
      ph.title = 'Look up the whole expression';
      ph.onclick = (e) => {
        e.stopPropagation();
        showTip(phrase, x, y, context);
      };
      acts.append(ph);
    }
    const gram = el('div', 'gram');
    gram.style.display = 'none';
    const senses = el('ul', 'senses');
    const extra = el('div');
    tip.append(hd, gram, tr, senses, acts, extra);
    let grammarNote = '';
    placeTip(x, y);
    let translation = '';
    listen.onclick = (e) => {
      e.stopPropagation();
      speak(text);
    };
    explain.onclick = async (e) => {
      e.stopPropagation();
      explain.disabled = true;
      const box = el('div', 'ai', 'Asking the AI tutor…');
      extra.append(box);
      placeTip(x, y);
      try {
        box.textContent = await env.aiExplain(text, widerContext(state.cues.findIndex((c) => c.text === context)) || context);
      } catch (err) {
        box.textContent = err.message;
      }
      explain.disabled = false;
      placeTip(x, y);
    };
    let saving = false;
    save.onclick = async (e) => {
      e.stopPropagation();
      if (saving) return;
      saving = true;
      try {
        await toggleSaved();
      } catch (err) {
        toast(err.message, 4000);
      }
      saving = false;
    };
    const toggleSaved = async () => {
      // Clicking "Saved" takes the word out of the vocabulary again.
      if (state.saved.has(text.toLowerCase()) && env.removeWord) {
        await env.removeWord(text);
        markUnsaved(text.toLowerCase());
        save.lastChild.textContent = 'Save';
        save.className = '';
        toast('Removed from your words');
        return;
      }
      // Saving before the translation arrived used to store it empty: wait for the one already on its way.
      const finalTranslation = translation || (await translate(text).catch(() => ''));
      const contextCue = state.cues.find((c) => c.text === context) || state.cues[state.shownIdx];
      const { clip, why, pending } = await clipForCue(contextCue);
      const entry = await env.save({ word: text, translation: finalTranslation, context, source: mediaTitle(), videoKey: state.key, audio: clip, grammar: grammarNote });
      if (pending) attachLater(contextCue, { word: entry.word });
      else if (!clip) toast(`Saved · no original audio: ${why}`, 6000);
      markSaved(entry.word);
      save.lastChild.textContent = 'Saved';
      save.className = 'saved';
    };
    // Grammar for single words (any language Wiktionary covers): dictionary form, article/gender, plural.
    if (!/\s/.test(text) && env.grammar) {
      env
        .grammar(text, context)
        .then((g) => {
          if (tipText !== text || !g || (!g.lemma && !g.gender && !g.separable)) return;
          const head = g.lemma || text;
          const lemmaLink = () => {
            const link = el('button', 'lemma', g.lemma);
            link.title = 'Open the dictionary form';
            link.onclick = (e) => {
              e.stopPropagation();
              showTip(g.lemma, x, y, context);
            };
            return link;
          };
          if (g.gender) {
            if (g.article) gram.append(el('span', `art ${g.gender}`, g.article));
            gram.append(g.lemma ? lemmaLink() : el('b', '', head));
            if (!g.article) gram.append(el('span', `art ${g.gender}`, g.genderLabel));
            else gram.append(el('span', 'muted', g.genderLabel));
            if (g.plural) gram.append(el('span', 'muted', `· pl. ${g.plural}`));
            const sep = g.article && !g.article.endsWith("'") ? ' ' : '';
            grammarNote = `${g.article ? g.article + sep : ''}${head}${g.article ? '' : ` (${g.genderLabel})`}${g.plural ? ` · pl. ${g.plural}` : ''}`;
          }
          if (g.separable) {
            // Separable verb: "fängt … an" is anfangen, not fangen.
            const { infinitive, verb, particle } = g.separable;
            const link = el('button', 'lemma', infinitive);
            link.title = 'Open the separable verb';
            link.onclick = (e) => {
              e.stopPropagation();
              showTip(infinitive, x, y, context);
            };
            const isSaved = () => state.saved.has(infinitive.toLowerCase());
            const saveVerb = el('button', 'lemma', isSaved() ? '★ saved' : '☆ save');
            saveVerb.title = `Save “${infinitive}” to your words (click again to remove)`;
            let busy = false;
            saveVerb.onclick = async (e) => {
              e.stopPropagation();
              if (busy) return;
              busy = true;
              try {
                if (isSaved() && env.removeWord) {
                  await env.removeWord(infinitive);
                  markUnsaved(infinitive.toLowerCase());
                  saveVerb.textContent = '☆ save';
                } else {
                  const contextCue = state.cues.find((c) => c.text === context) || state.cues[state.shownIdx];
                  const t = await translate(infinitive).catch(() => '');
                  const { clip, pending } = await clipForCue(contextCue);
                  const entry = await env.save({ word: infinitive, translation: t, context, source: mediaTitle(), videoKey: state.key, audio: clip, grammar: `${verb} … ${particle}` });
                  if (pending) attachLater(contextCue, { word: entry.word });
                  markSaved(entry.word);
                  saveVerb.textContent = '★ saved';
                }
              } catch (err) {
                toast(err.message, 4000);
              }
              busy = false;
            };
            gram.append(el('span', 'muted', `${verb} … ${particle} →`), link, saveVerb);
            const meaning = el('span', 'muted', '');
            gram.insertBefore(meaning, saveVerb);
            translate(infinitive).then((t) => (meaning.textContent = `(${t})`), () => {});
            grammarNote = `${verb} … ${particle} → ${infinitive}`;
          } else if (g.lemma && !g.gender) {
            gram.append(el('span', 'muted', 'dictionary form'), lemmaLink());
            grammarNote = `→ ${g.lemma}`;
          }
          gram.style.display = '';
          placeTip(x, y);
        })
        .catch(() => {});
    }
    // Monolingual dictionary for single words: phonetics, senses (with part-of-speech chips) and links.
    if (!/\s/.test(text) && env.define) {
      env
        .define(text)
        .then((d) => {
          if (tipText !== text) return;
          if (d.phonetic) hd.append(el('span', 'ph', d.phonetic));
          for (const sense of (d.senses || []).slice(0, 3)) {
            const li = el('li');
            const pos = (sense.partOfSpeech || '').toLowerCase();
            if (pos) li.append(el('span', `pos ${pos.split(' ')[0]}`, pos));
            li.append(sense.definition);
            senses.append(li);
          }
          const links = el('div', 'links');
          for (const l of d.links || []) {
            const a = el('a', '', l.name);
            a.href = l.url;
            a.target = '_blank';
            a.rel = 'noopener';
            links.append(a);
          }
          if (links.childElementCount) extra.append(links);
          placeTip(x, y);
        })
        .catch(() => {});
    } else if (findPhrases(text, lang()).length) {
      const li = el('li');
      li.append(el('span', 'pos phrase', 'expression'), 'phrasal verb or idiom');
      senses.append(li);
    }
    try {
      translation = await translate(text);
      if (tipText !== text) return;
      tr.textContent = translation;
      tr.classList.remove('loading');
      placeTip(x, y);
    } catch (err) {
      tr.textContent = `Translation failed: ${err.message}`;
    }
  }

  function hideTip(ms = 300) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      tip.style.display = 'none';
      tipText = null;
      resumeAfterHover();
    }, ms);
  }

  const hasSelection = () => {
    const s = getSelection();
    return s && !s.isCollapsed && s.toString().trim().length > 0;
  };

  root.addEventListener('mouseover', (e) => {
    const w = e.target.closest?.(`.${P}-w`);
    if (!w || hasSelection()) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      const r = w.getBoundingClientRect();
      showTip(w.dataset.word, r.left + r.width / 2, r.top, contextFor(w), w.dataset.phrase);
    }, 160);
  });
  root.addEventListener('mouseout', (e) => {
    if (e.target.closest?.(`.${P}-w`)) {
      clearTimeout(hoverTimer);
      hideTip(400);
    }
  });
  tip.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  tip.addEventListener('mouseleave', () => hideTip());

  // Stremio toggles play on clicks in the player: keep our clicks and keys to ourselves.
  for (const node of [subs, bar, panel, tip]) {
    for (const type of ['click', 'dblclick', 'mousedown', 'pointerdown', 'wheel']) node.addEventListener(type, (e) => e.stopPropagation());
  }
  // Our controls must not keep the keyboard focus: Space would "click" the focused one again (the ★ then saved the
  // line now on screen, i.e. the next one) instead of reaching Stremio's play/pause. Text fields keep it.
  const isTextField = (n) => n?.matches?.('textarea, input:not([type]), input[type=text], input[type=search]');
  for (const node of [root, tip]) {
    node.addEventListener('mousedown', (e) => e.target.closest?.('button, [role=button]') && e.preventDefault(), true);
    for (const type of ['click', 'change']) {
      node.addEventListener(type, () => {
        const a = document.activeElement;
        if (a && a !== document.body && node.contains(a) && !isTextField(a)) a.blur();
      });
    }
  }

  root.addEventListener('mouseup', () => {
    setTimeout(() => {
      if (!hasSelection()) return;
      const sel = getSelection();
      const text = sel.toString().replace(/\s+/g, ' ').trim();
      if (!text || text.length > 300 || !root.contains(sel.anchorNode)) return;
      const r = sel.getRangeAt(0).getBoundingClientRect();
      clearTimeout(hoverTimer);
      showTip(text, r.left + r.width / 2, r.top, contextFor(sel.anchorNode.parentElement));
    }, 10);
  });

  subs.addEventListener('mouseenter', () => {
    const v = state.video;
    if (v && state.hoverPause && !v.paused) {
      state.pausedByHover = true;
      v.pause();
    }
  });
  subs.addEventListener('mouseleave', (e) => {
    if (tip.contains(e.relatedTarget)) return;
    if (tip.style.display === 'none') resumeAfterHover();
  });
  function resumeAfterHover() {
    if (!state.pausedByHover || hasSelection() || subs.matches(':hover')) return;
    state.pausedByHover = false;
    state.video?.play();
  }

  // Show the toolbar briefly when the mouse moves over the player, like Stremio's own controls.
  let activeTimer = null;
  document.addEventListener('mousemove', () => {
    if (!state.video) return;
    root.classList.add(`${P}-active`);
    clearTimeout(activeTimer);
    activeTimer = setTimeout(() => root.classList.remove(`${P}-active`), 2500);
  });

  // ---------- attach to the player ----------
  function position() {
    const v = state.video;
    if (!v) return;
    const r = v.getBoundingClientRect();
    Object.assign(root.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const fs = document.fullscreenElement;
    if (fs !== fsSeen) {
      fsSeen = fs;
      topLayer = false;
      for (const node of [root, tip]) node.removeAttribute('popover');
    }
    const host = (!topLayer && fs) || document.body;
    if (root.parentElement !== host) host.append(root);
    if (tip.parentElement !== host) host.append(tip);
    if (!fs || !canTopLayer) return;
    if (!topLayer && !root.getClientRects().length) {
      topLayer = true;
      document.body.append(root, tip);
    }
    if (topLayer && !root.matches(':popover-open')) {
      for (const node of [root, tip]) {
        node.setAttribute('popover', 'manual');
        node.showPopover();
      }
    }
  }
  // Full screen shows the full-screen element and the top layer, nothing else. The overlay moves into that element,
  // where it stays clickable. An element that cannot show children (the <video> itself, a player's shadow host)
  // leaves it with no box: there it joins the top layer as a popover. The browser lets nothing outside the
  // full-screen element be hovered or clicked, so in that case the subtitles show but words cannot be looked up.
  const canTopLayer = typeof HTMLElement.prototype.showPopover === 'function';
  let fsSeen = null;
  let topLayer = false;

  function frame() {
    if (state.video) {
      if (!state.video.isConnected) detach();
      else {
        position();
        root.style.visibility = env.suspended?.() ? 'hidden' : '';
        update();
      }
    }
    requestAnimationFrame(frame);
  }

  function detach() {
    state.video = null;
    root.remove();
    tip.remove();
  }

  /** The Stremio player: its route names the video. */
  function locateStremio() {
    const info = parsePlayerHash(location.hash);
    return info ? { info, video: document.querySelector('video') } : null;
  }

  let initializing = false;
  async function check() {
    const found = env.locate ? env.locate() : locateStremio();
    if (!found) {
      if (state.video) detach();
      state.key = '';
      return;
    }
    const { info, video } = found;
    if (!video) return;
    if (!state.settings) {
      // check() runs on hashchange, navigation and a timer: the first load must happen once, not once per call.
      if (initializing) return;
      initializing = true;
      try {
        state.settings = await env.settings();
        const vocab = await env.vocab();
        state.saved = new Set(vocab.map((w) => w.word));
        state.vocabMap = new Map(vocab.map((w) => [w.word, w]));
        state.savedLines = new Set(((await env.sentences?.()) || []).map((s) => s.text));
        applyStyle(); // accent colour from the settings
      } catch (err) {
        console.warn('[Language Learning]', err);
        state.settings = null;
        return;
      } finally {
        initializing = false;
      }
      // Popup changes apply right away (no need to reload the Stremio tab).
      // Words and sentences saved or deleted elsewhere (Learning Center, another tab) show here too.
      env.onSavedChanged?.(({ vocab, sentences }) => {
        if (vocab) {
          state.saved = new Set(vocab.map((w) => w.word));
          state.vocabMap = new Map(vocab.map((w) => [w.word, w])); // reviews move words from learning to known
        }
        if (sentences) state.savedLines = new Set(sentences.map((s) => s.text));
        repaintSaved();
      });
      loadWordStates();
      env.onWordStatesChanged?.(() => loadWordStates(false)); // marks or levels only: the word list stays
      env.onSettingsChanged?.((next) => {
        const prev = state.settings || {};
        state.settings = next;
        state.pronounceServerDown = false; // give the pronunciation server another chance
        applyStyle();
        const subtitlesChanged = ['learn', 'native', 'engine', 'translationFirst', 'showRomanization'].some((k) => prev[k] !== next[k]);
        if (subtitlesChanged) state.key = ''; // reload the learning subtitles on the next check
        // Word translations were made for the old language pair or engine.
        if (['learn', 'native', 'engine'].some((k) => prev[k] !== next[k])) translations.clear();
        if (prev.learn !== next.learn) loadWordStates(); // another language: another word list
        else repaintStates(); // word colours turned on or off
        toast(state.shadowing ? `Settings updated · scoring: ${shadowEngineLabel()}` : 'Settings updated', 3500);
      });
    }
    if (state.video !== video) {
      // timeupdate keeps loop / auto-pause / dictation working even when animation frames are throttled.
      video.addEventListener('timeupdate', () => state.video === video && update());
      video.addEventListener('seeked', () => state.video === video && update());
      video.addEventListener('play', endGuess);
      startAudioTap(video);
      logPlayback(video);
      if (Number(speedSel.value) !== 1) video.playbackRate = Number(speedSel.value); // Stremio made a new player
    }
    state.video = video;
    position();
    const key = `${info.type}/${info.videoId}`;
    if (key !== state.key) {
      state.key = key;
      state.offset = 0;
      loadForVideo(info);
    }
  }

  addEventListener('hashchange', check);
  env.onNavigate?.(check);
  setInterval(check, 1500);
  requestAnimationFrame(frame);
  check();
}
