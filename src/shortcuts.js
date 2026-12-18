// Keyboard shortcuts: defaults, the learner's own choices (settings.shortcuts), matching and display.
// Combos use KeyboardEvent.code ("Alt+KeyK"), so they work with any keyboard layout and Alt never types symbols.

export const PLAYER_SHORTCUTS = [
  { id: 'prev', label: 'Previous line', key: 'Alt+KeyA' },
  { id: 'replay', label: 'Replay the line', key: 'Alt+KeyS' },
  { id: 'missed', label: "Didn't catch it: replay slower, note the words", key: 'Alt+KeyM' },
  { id: 'next', label: 'Next line', key: 'Alt+KeyD' },
  { id: 'saveLine', label: 'Save the line ★', key: 'Alt+KeyK' },
  { id: 'loop', label: 'Loop the line', key: 'Alt+KeyL' },
  { id: 'autoPause', label: 'Auto-pause: off · every line · i+1 lines', key: 'Alt+KeyP' },
  { id: 'newOnly', label: 'Show only lines with new words', key: 'Alt+KeyN' },
  { id: 'hoverPause', label: 'Pause while hovering the subtitle', key: 'Alt+KeyH' },
  { id: 'trans', label: 'Translation: show · blur · hide · test', key: 'Alt+KeyT' },
  { id: 'peek', label: 'Hold to see what is blurred or hidden', key: 'Alt+KeyV', hold: true },
  { id: 'toggle', label: 'Show / hide learning subtitles', key: 'Alt+KeyC' },
  { id: 'panel', label: 'Side panel', key: 'Alt+KeyB' },
  { id: 'wordFollow', label: 'Word-by-word highlight', key: 'Alt+KeyW' },
  { id: 'shadow', label: 'Shadowing mode', key: 'Alt+KeyR' },
  { id: 'dictation', label: 'Dictation mode', key: 'Alt+KeyX' },
  { id: 'grammar', label: 'Explain the grammar (AI)', key: 'Alt+KeyG' },
  { id: 'quiz', label: 'Episode quiz', key: 'Alt+KeyQ' },
  { id: 'syncMinus', label: 'Subtitles earlier (−0.25 s)', key: 'Alt+Comma' },
  { id: 'syncPlus', label: 'Subtitles later (+0.25 s)', key: 'Alt+Period' },
  { id: 'slower', label: 'Slower', key: 'Alt+BracketLeft' },
  { id: 'faster', label: 'Faster', key: 'Alt+BracketRight' },
  { id: 'bigger', label: 'Bigger subtitles', key: 'Alt+Equal' },
  { id: 'smaller', label: 'Smaller subtitles', key: 'Alt+Minus' },
  { id: 'liftUp', label: 'Subtitles higher', key: 'Alt+ArrowUp' },
  { id: 'liftDown', label: 'Subtitles lower', key: 'Alt+ArrowDown' },
];

export const REVIEW_SHORTCUTS = [
  { id: 'reveal', label: 'Show answer', key: 'Space' },
  { id: 'again', label: 'Again', key: 'Digit1' },
  { id: 'hard', label: 'Hard', key: 'Digit2' },
  { id: 'good', label: 'Good', key: 'Digit3' },
  { id: 'easy', label: 'Easy', key: 'Digit4' },
];

const MODIFIER_CODES = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/;

const KEYCODE_NAMES = {
  8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Control', 18: 'Alt', 27: 'Escape', 32: 'Space',
  33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown',
  45: 'Insert', 46: 'Delete', 91: 'Meta', 186: 'Semicolon', 187: 'Equal', 188: 'Comma', 189: 'Minus', 190: 'Period',
  191: 'Slash', 192: 'Backquote', 219: 'BracketLeft', 220: 'Backslash', 221: 'BracketRight', 222: 'Quote',
};
/** A KeyboardEvent.code-style name from keyCode / key, for events that carry no code. */
function codeFromKey(e) {
  const k = e.keyCode || 0;
  if (k >= 65 && k <= 90) return `Key${String.fromCharCode(k)}`;
  if (k >= 48 && k <= 57) return `Digit${k - 48}`;
  if (k >= 96 && k <= 105) return `Digit${k - 96}`;
  if (k >= 112 && k <= 135) return `F${k - 111}`;
  if (KEYCODE_NAMES[k]) return KEYCODE_NAMES[k];
  const key = e.key || '';
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) return `Digit${key}`;
  if (key === ' ') return 'Space';
  return /^(F\d+|Arrow\w+|Enter|Escape|Tab|Home|End|PageUp|PageDown|Insert|Delete|Backspace)$/.test(key) ? key : '';
}

/** "Ctrl+Alt+Shift+Meta+Code" for a keydown event, or null for a modifier pressed alone. */
export function comboFromEvent(e) {
  // Controller mappers (Wiimote, gamepad tools) often send keys without a physical code: rebuild it.
  const raw = e.code && e.code !== 'Unidentified' ? e.code : codeFromKey(e);
  if (!raw || MODIFIER_CODES.test(raw)) return null;
  const code = raw.replace(/^Numpad(\d)$/, 'Digit$1');
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', code].filter(Boolean).join('+');
}

const KEY_NAMES = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: ',', Period: '.', Slash: '/', Semicolon: ';',
  Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Equal: '=', Minus: '-', Backquote: '`',
};
/** Human label: "Alt+KeyK" → "Alt+K". */
export function keyLabel(combo) {
  if (!combo) return '—';
  return combo
    .split('+')
    .map((part) => KEY_NAMES[part] || part.replace(/^Key([A-Z])$/, '$1').replace(/^Digit(\d)$/, '$1'))
    .join('+');
}

/** id → combo, the learner's choices over the defaults ('' = turned off). */
export function resolveShortcuts(defs, custom = {}) {
  return Object.fromEntries(defs.map((d) => [d.id, custom?.[d.id] ?? d.key]));
}

/** The action a key press triggers, or null. */
export function matchShortcut(map, e) {
  const combo = comboFromEvent(e);
  if (!combo) return null;
  return Object.keys(map).find((id) => map[id] === combo) || null;
}

/** Pairs of actions bound to the same combo: [[idA, idB, combo]]. */
export function findConflicts(map) {
  const out = [];
  const ids = Object.keys(map);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) if (map[ids[i]] && map[ids[i]] === map[ids[j]]) out.push([ids[i], ids[j], map[ids[i]]]);
  }
  return out;
}

/** Whether a keyup ends a held shortcut: its key, or one of its modifiers, was released. */
export function releasesShortcut(combo, e) {
  if (!combo) return false;
  const code = e.code && e.code !== 'Unidentified' ? e.code : codeFromKey(e);
  if (!code) return false;
  const parts = combo.split('+');
  if (code.replace(/^Numpad(\d)$/, 'Digit$1') === parts[parts.length - 1]) return true;
  const modifier = { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Meta', OS: 'Meta' }[code.replace(/(Left|Right)$/, '')];
  return Boolean(modifier && parts.slice(0, -1).includes(modifier));
}
