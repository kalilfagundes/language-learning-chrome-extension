// Backup file of everything the learner built (words with their review history, sentences, watch-later, settings and
// the original-audio clips), and the merge used to restore it on another computer or browser.

export const BACKUP_FORMAT = 'stremio-language-learning-backup/1';
const SECRETS = ['anthropicKey', 'deeplKey'];

const withoutSecrets = (settings = {}) => Object.fromEntries(Object.entries(settings).filter(([k]) => !SECRETS.includes(k)));
// Settings that name a server the extension sends words, audio or recordings to. A backup file can come from anyone,
// so on restore these are only taken when they point at this computer.
const ENDPOINTS = ['ankiUrl', 'openPronounceUrl'];
const isLoopback = (url) => {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** @param {{vocab: object[], sentences: object[], watchLater: object[], settings: object, audio: Record<string,string>, now?: number}} data */
export function buildBackup({ vocab = [], sentences = [], watchLater = [], settings = {}, audio = {}, wordMarks = {}, wordLevels = {}, earGaps = {}, now = Date.now() }) {
  const used = new Set([...vocab, ...sentences].map((x) => x.audioId).filter(Boolean));
  return {
    format: BACKUP_FORMAT,
    exportedAt: now,
    vocab,
    sentences,
    watchLater,
    settings: withoutSecrets(settings),
    wordMarks,
    wordLevels,
    earGaps,
    audio: Object.fromEntries(Object.entries(audio).filter(([id]) => used.has(id))),
  };
}

const FILLABLE = ['translation', 'context', 'source', 'grammar', 'audioId', 'videoKey', 'contexts'];
/** Keep `base`, filling the details it lacks from `other`. */
const fill = (base, other) => {
  const out = { ...base };
  for (const k of FILLABLE) if (!out[k] && other[k]) out[k] = other[k];
  return out;
};

/**
 * Merge a backup into the current data; nothing here is lost.
 * @param defaults the extension's default settings: a setting still at its default takes the backup's value,
 *   one changed on this computer stays.
 */
export function mergeBackup(current, backup, defaults = {}) {
  if (backup?.format !== BACKUP_FORMAT) throw new Error('This file is not a backup of Language Learning for Stremio.');
  const vocab = [...(current.vocab || [])];
  let words = 0;
  for (const incoming of backup.vocab || []) {
    const i = vocab.findIndex((w) => w.word === incoming.word);
    if (i < 0) {
      vocab.push(incoming);
      words += 1;
      continue;
    }
    const here = vocab[i];
    // The copy reviewed last carries the true schedule.
    vocab[i] = (incoming.last ?? 0) > (here.last ?? 0) ? fill(incoming, here) : fill(here, incoming);
  }
  const sentences = [...(current.sentences || [])];
  let lines = 0;
  for (const incoming of backup.sentences || []) {
    const i = sentences.findIndex((s) => s.text === incoming.text);
    if (i < 0) {
      sentences.push(incoming);
      lines += 1;
    } else {
      const here = sentences[i];
      sentences[i] = (incoming.last ?? 0) > (here.last ?? 0) ? fill(incoming, here) : fill(here, incoming);
    }
  }
  const watch = new Map((current.watchLater || []).map((x) => [x.key, x]));
  for (const incoming of backup.watchLater || []) {
    const here = watch.get(incoming.key);
    if (!here || (incoming.added ?? 0) > (here.added ?? 0)) watch.set(incoming.key, incoming);
  }
  const settings = { ...current.settings };
  for (const [k, v] of Object.entries(withoutSecrets(backup.settings))) {
    if (ENDPOINTS.includes(k) && !isLoopback(v)) continue;
    if (settings[k] === undefined || settings[k] === defaults[k]) settings[k] = v;
  }
  // Marks and levels set on this computer stay; the backup adds the ones it lacks.
  const wordMarks = { ...(backup.wordMarks || {}), ...(current.wordMarks || {}) };
  const wordLevels = { ...(backup.wordLevels || {}), ...(current.wordLevels || {}) };
  const earGaps = { ...(backup.earGaps || {}), ...(current.earGaps || {}) };
  const used = new Set([...vocab, ...sentences].map((x) => x.audioId).filter(Boolean));
  return {
    vocab,
    wordMarks,
    wordLevels,
    earGaps,
    sentences,
    watchLater: [...watch.values()].sort((a, b) => (b.added ?? 0) - (a.added ?? 0)),
    settings,
    audio: Object.fromEntries(Object.entries(backup.audio || {}).filter(([id]) => used.has(id))),
    added: { words, sentences: lines },
  };
}
