import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER_SHORTCUTS, REVIEW_SHORTCUTS, comboFromEvent, keyLabel, resolveShortcuts, matchShortcut, findConflicts } from '../src/shortcuts.js';

const ev = (code, mods = {}) => ({ code, key: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

test('a key press becomes a layout-independent combo, modifiers in a fixed order', () => {
  assert.equal(comboFromEvent(ev('KeyK', { altKey: true })), 'Alt+KeyK');
  assert.equal(comboFromEvent(ev('KeyK', { shiftKey: true, ctrlKey: true })), 'Ctrl+Shift+KeyK');
  assert.equal(comboFromEvent(ev('Space')), 'Space');
  assert.equal(comboFromEvent(ev('Numpad3')), 'Digit3', 'numpad digits count as digits');
  assert.equal(comboFromEvent(ev('AltLeft', { altKey: true })), null, 'a modifier alone is not a shortcut yet');
});

test('combos read like the keys on the keyboard', () => {
  assert.equal(keyLabel('Alt+KeyK'), 'Alt+K');
  assert.equal(keyLabel('Digit1'), '1');
  assert.equal(keyLabel('Alt+ArrowUp'), 'Alt+↑');
  assert.equal(keyLabel('Alt+Comma'), 'Alt+,');
  assert.equal(keyLabel('Alt+BracketLeft'), 'Alt+[');
  assert.equal(keyLabel('Space'), 'Space');
  assert.equal(keyLabel(''), '—', 'turned off');
});

test('your choices replace the defaults; an empty one turns the shortcut off', () => {
  const map = resolveShortcuts(PLAYER_SHORTCUTS, { saveLine: 'Ctrl+KeyS', loop: '' });
  assert.equal(map.saveLine, 'Ctrl+KeyS');
  assert.equal(map.loop, '');
  assert.equal(map.prev, 'Alt+KeyA', 'untouched ones keep the default');
  assert.equal(matchShortcut(map, ev('KeyS', { ctrlKey: true })), 'saveLine');
  assert.equal(matchShortcut(map, ev('KeyL', { altKey: true })), null, 'turned off');
  assert.equal(matchShortcut(map, ev('KeyK', { altKey: true })), null, 'the old combo is free again');
  const review = resolveShortcuts(REVIEW_SHORTCUTS, {});
  assert.equal(matchShortcut(review, ev('Numpad3')), 'good');
});

test('two actions on the same keys are reported', () => {
  const map = resolveShortcuts(PLAYER_SHORTCUTS, { saveLine: 'Alt+KeyA' });
  assert.deepEqual(findConflicts(map), [['prev', 'saveLine', 'Alt+KeyA']]);
  assert.deepEqual(findConflicts(resolveShortcuts(PLAYER_SHORTCUTS, {})), [], 'the defaults do not clash');
});

test('keys sent by controller mappers without a physical code still match (falls back to keyCode / key)', () => {
  const virtual = (key, keyCode, mods = {}) => ({ code: '', key, keyCode, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });
  assert.equal(comboFromEvent(virtual('k', 75, { altKey: true })), 'Alt+KeyK');
  assert.equal(comboFromEvent({ ...virtual('k', 75, { altKey: true }), code: 'Unidentified' }), 'Alt+KeyK');
  assert.equal(comboFromEvent(virtual('F8', 119)), 'F8');
  assert.equal(comboFromEvent(virtual(' ', 32)), 'Space');
  assert.equal(comboFromEvent(virtual('3', 51)), 'Digit3');
  assert.equal(comboFromEvent(virtual('ArrowUp', 38, { altKey: true })), 'Alt+ArrowUp');
  assert.equal(comboFromEvent(virtual('Alt', 18, { altKey: true })), null, 'a modifier alone');
  const map = resolveShortcuts(PLAYER_SHORTCUTS, {});
  assert.equal(matchShortcut(map, virtual('k', 75, { altKey: true })), 'saveLine');
});

test('a hold shortcut ends when its key or one of its modifiers is released', async () => {
  const { releasesShortcut } = await import('../src/shortcuts.js');
  const up = (code, extra = {}) => ({ code, key: '', keyCode: 0, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...extra });
  assert.ok(releasesShortcut('Alt+KeyV', up('KeyV')));
  assert.ok(releasesShortcut('Alt+KeyV', up('AltLeft')), 'letting go of Alt ends it too');
  assert.ok(!releasesShortcut('Alt+KeyV', up('KeyK')));
  assert.ok(releasesShortcut('KeyT', up('', { key: 't', keyCode: 84 })), 'controller mappers: no physical code');
  assert.ok(!releasesShortcut('KeyT', up('ShiftLeft')));
  const map = resolveShortcuts(PLAYER_SHORTCUTS, {});
  assert.equal(map.peek, 'Alt+KeyV');
});
