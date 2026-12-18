// Vocabulary-book rules, independent of where the words are stored (JSON file on the
// server, chrome.storage in the extension). Every function returns a new list.
import { schedule } from './srs.js';

export const wordKey = (word) => String(word).trim().toLowerCase();

/** Add a word, or fill in missing details of one already saved. */
export function saveWord(words, { word, translation = '', context = '', source = '', audioId = '', videoKey = '', grammar = '' }, now = Date.now()) {
  const k = wordKey(word);
  const existing = words.find((w) => w.word === k);
  if (!existing) {
    const entry = { word: k, translation, context, source, added: now, ...(audioId && { audioId }), ...(videoKey && { videoKey }), ...(grammar && { grammar }) };
    return { words: [...words, entry], entry };
  }
  // Only empty fields are filled: the first sentence, its source and its clip stay together.
  const entry = {
    ...existing,
    translation: existing.translation || translation,
    context: existing.context || context,
    source: existing.source || source,
    ...(!existing.audioId && audioId && { audioId }),
    ...(!existing.videoKey && videoKey && { videoKey }),
    ...(!existing.grammar && grammar && { grammar }),
  };
  return { words: words.map((w) => (w === existing ? entry : w)), entry };
}

export const MAX_CONTEXTS = 6;

/**
 * More lines a saved word was heard in (another scene, another episode): reviews rotate through them, so the word
 * is recognised outside the one sentence it was saved from. The first context (with its audio clip) stays the main
 * one; extra lines are kept newest last, at most MAX_CONTEXTS. items: [{ word, context, source }].
 */
export function addContexts(words, items) {
  let added = 0;
  const byWord = new Map();
  for (const item of items || []) {
    const k = wordKey(item.word || '');
    const text = String(item.context || '').trim();
    if (k && text) byWord.set(k, [...(byWord.get(k) || []), { text, source: item.source || '' }]);
  }
  const next = words.map((w) => {
    const fresh = byWord.get(w.word);
    if (!fresh) return w;
    const have = new Set([w.context, ...(w.contexts || []).map((c) => c.text)].filter(Boolean).map((t) => t.trim()));
    const extra = fresh.filter((c) => !have.has(c.text) && have.add(c.text));
    if (!extra.length) return w;
    added += extra.length;
    return { ...w, contexts: [...(w.contexts || []), ...extra].slice(-MAX_CONTEXTS) };
  });
  return { words: added ? next : words, added };
}

export function removeWord(words, word) {
  const k = wordKey(word);
  return words.filter((w) => w.word !== k);
}

/** Record a flashcard answer; returns null entry when the word is not in the book. */
export function reviewWord(words, word, grade, now = Date.now()) {
  const k = wordKey(word);
  const existing = words.find((w) => w.word === k);
  if (!existing) return { words, entry: null };
  const entry = schedule(existing, Number(grade), now); // keeps the word's fields and adds the FSRS state
  return { words: words.map((w) => (w === existing ? entry : w)), entry };
}

/** Review a saved sentence (FSRS), like a word. */
export function reviewSentence(sentences, text, grade, now = Date.now()) {
  const existing = sentences.find((s) => s.text === text);
  if (!existing) return { sentences, entry: null };
  const entry = schedule(existing, Number(grade), now);
  return { sentences: sentences.map((s) => (s === existing ? entry : s)), entry };
}

export function toCsv(words) {
  const cell = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return words.map((w) => [w.word, w.translation, w.context].map(cell).join(',') + '\n').join('');
}

/** Parse CSV/TSV (our export, Anki, spreadsheets) into { word, translation, context } rows. */
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const delim = src.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delim) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const entries = rows
    .filter((r) => r[0]?.trim())
    .map(([word, translation = '', context = '']) => ({ word: word.trim(), translation: translation.trim(), context: context.trim() }));
  if (entries[0] && /^(front|word|term|palavra)$/i.test(entries[0].word)) entries.shift();
  return entries;
}

/** Merge imported rows into the book; words already saved keep their review progress. */
export function importWords(words, rows, now = Date.now()) {
  let list = words;
  let added = 0;
  for (const row of rows) {
    const exists = list.some((w) => w.word === wordKey(row.word));
    if (exists) continue;
    list = saveWord(list, row, now).words;
    added++;
  }
  return { words: list, added };
}

/** Bookmark a subtitle sentence (newest first, no duplicates). */
export function saveSentence(sentences, { text, translation = '', source = '', start = 0, audioId = '', videoKey = '' }, now = Date.now()) {
  if (sentences.some((s) => s.text === text)) return sentences;
  return [{ text, translation, source, start, added: now, ...(audioId && { audioId }), ...(videoKey && { videoKey }) }, ...sentences];
}

/**
 * Fill in missing translations of saved words ({word}) and sentences ({text}) with one batched call.
 * @param {(texts: string[]) => Promise<string[]>} translate
 */
export async function fillTranslations(items, translate) {
  const missing = items.map((x, i) => [x, i]).filter(([x]) => !String(x.translation || '').trim());
  if (!missing.length) return { items, changed: 0 };
  const results = await translate(missing.map(([x]) => x.word ?? x.text));
  const out = [...items];
  let changed = 0;
  missing.forEach(([x, i], k) => {
    if (results[k]) {
      out[i] = { ...x, translation: results[k] };
      changed++;
    }
  });
  return { items: out, changed };
}
