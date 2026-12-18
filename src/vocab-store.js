// Per-user vocabulary book on the server, persisted as one small JSON file per user.
import fs from 'node:fs';
import path from 'node:path';
import { saveWord, removeWord, reviewWord } from './vocab-book.js';

export { toCsv } from './vocab-book.js';

export function createVocabStore(dataDir, now = Date.now) {
  const dir = path.join(dataDir, 'vocab');
  fs.mkdirSync(dir, { recursive: true });

  const fileFor = (user) => path.join(dir, `${user}.json`);

  function read(user) {
    let text;
    try {
      text = fs.readFileSync(fileFor(user), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return []; // nothing saved yet
      throw err; // a locked or unreadable file is not an empty book: saving now would overwrite it
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`The vocabulary file ${fileFor(user)} is damaged; it was left untouched. Repair or move it, then try again.`);
    }
  }

  function write(user, words) {
    const file = fileFor(user);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(words, null, 1));
    fs.renameSync(tmp, file);
  }

  return {
    list: (user) => read(user),

    save(user, input) {
      const { words, entry } = saveWord(read(user), input, now());
      write(user, words);
      return entry;
    },

    review(user, word, grade) {
      const { words, entry } = reviewWord(read(user), word, grade, now());
      if (entry) write(user, words);
      return entry;
    },

    remove(user, word) {
      write(user, removeWord(read(user), word));
    },
  };
}
