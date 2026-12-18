// Export saved words and sentences to Anki through the AnkiConnect add-on (https://foosoft.net/projects/anki-connect/),
// with the original audio clip from the video on the card.
import { makeCloze } from './cards.js';

/** Our own note type, so the export works whatever language Anki's built-in "Basic" type is named in. */
export const ANKI_MODEL = {
  name: 'Stremio Language Learning',
  fields: ['Front', 'Back', 'Context', 'Source', 'Audio', 'Cloze'],
  css: '.card{font-family:system-ui,sans-serif;font-size:22px;text-align:center;color:#222;background:#fff}.ctx{font-size:16px;color:#555;margin-top:12px}.ctx b{color:#7c4dff}.gram{font-size:15px;color:#7c4dff;margin-top:6px}.src{font-size:12px;color:#999;margin-top:10px}.gap{color:#7c4dff;font-weight:700}.listen{font-size:40px}.night_mode .card{color:#eee;background:#222}',
  templates: [
    {
      Name: 'Recognition',
      Front: '<div class="front">{{Front}}</div>{{#Context}}<div class="ctx">{{Context}}</div>{{/Context}}',
      Back: '{{FrontSide}}<hr id="answer"><div class="back">{{Back}}</div>{{Audio}}{{#Source}}<div class="src">{{Source}}</div>{{/Source}}',
    },
    {
      // Hear the line from the film, understand it. Only for notes with a clip.
      Name: 'Listening',
      Front: '{{#Audio}}<div class="listen">🎧</div>{{Audio}}{{/Audio}}',
      Back: '{{FrontSide}}<hr id="answer"><div class="front">{{Front}}</div>{{#Context}}<div class="ctx">{{Context}}</div>{{/Context}}<div class="back">{{Back}}</div>{{#Source}}<div class="src">{{Source}}</div>{{/Source}}',
    },
    {
      // The line with the word blanked: recall the word. Only for words saved with their sentence.
      Name: 'Fill the gap',
      Front: '{{#Cloze}}<div class="ctx" style="font-size:22px;color:inherit">{{Cloze}}</div><div class="src">{{Back}}</div>{{/Cloze}}',
      Back: '{{#Cloze}}<div class="ctx" style="font-size:22px;color:inherit">{{Context}}</div><hr id="answer"><div class="front">{{Front}}</div><div class="back">{{Back}}</div>{{Audio}}{{/Cloze}}',
    },
  ],
};

const escapeHtml = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Context sentence with the saved word in bold (whole word, any case). */
function highlight(context, word) {
  const c = makeCloze(context, word);
  return c ? `${escapeHtml(c.before)}<b>${escapeHtml(c.answer)}</b>${escapeHtml(c.after)}` : escapeHtml(context);
}
/** Context sentence with the saved word blanked, or '' (then Anki makes no fill-the-gap card). */
function gap(context, word) {
  const c = makeCloze(context, word);
  return c ? `${escapeHtml(c.before)}<span class="gap">_____</span>${escapeHtml(c.after)}` : '';
}

/**
 * AnkiConnect `addNotes` notes for saved words and sentences.
 * @param {{words: object[], sentences: object[], deck: string, audioFor?: (audioId: string) => Promise<string|null>}} opts
 *   audioFor returns the base64 WAV of a clip.
 */
export async function buildAnkiNotes({ words = [], sentences = [], deck, audioFor = async () => null }) {
  const note = async ({ front, back, context, source, audioId, kind, grammar = '', cloze = '' }) => {
    const n = {
      deckName: deck,
      modelName: ANKI_MODEL.name,
      fields: { Front: escapeHtml(front), Back: escapeHtml(back) + (grammar ? `<div class="gram">${escapeHtml(grammar)}</div>` : ''), Context: context, Source: escapeHtml(source), Audio: '', Cloze: cloze },
      options: { allowDuplicate: false, duplicateScope: 'deck' },
      tags: ['stremio-language-learning', kind],
    };
    const data = audioId ? await audioFor(audioId) : null;
    if (data) n.audio = [{ data, filename: `sll-${audioId}.wav`, fields: ['Audio'] }];
    return n;
  };
  const out = [];
  for (const w of words) {
    out.push(await note({ front: w.word, back: w.translation, context: highlight(w.context || '', w.word), source: w.source, audioId: w.audioId, kind: 'word', grammar: w.grammar, cloze: gap(w.context || '', w.word) }));
  }
  for (const s of sentences) {
    out.push(await note({ front: s.text, back: s.translation, context: '', source: s.source, audioId: s.audioId, kind: 'sentence' }));
  }
  return out;
}

export function createAnkiConnect({ url = 'http://127.0.0.1:8765', fetch = globalThis.fetch } = {}) {
  async function invoke(action, params) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', body: JSON.stringify({ action, version: 6, ...(params && { params }) }) });
    } catch {
      throw new Error('Anki is not reachable. Open Anki with the AnkiConnect add-on installed (code 2055492159), then try again.');
    }
    const { result, error } = await res.json();
    if (error) throw new Error(`AnkiConnect: ${error}`);
    return result;
  }

  return {
    invoke,
    /** Adds the notes Anki does not have yet. */
    async exportNotes(notes, deck) {
      const { permission } = await invoke('requestPermission');
      if (permission !== 'granted') throw new Error('Anki did not allow this extension. Click “Yes” in the AnkiConnect dialog in Anki, then try again.');
      if (!(await invoke('modelNames')).includes(ANKI_MODEL.name)) {
        await invoke('createModel', { modelName: ANKI_MODEL.name, inOrderFields: ANKI_MODEL.fields, css: ANKI_MODEL.css, cardTemplates: ANKI_MODEL.templates });
      } else {
        // A note type made by an older version: add the fields and card types it lacks.
        const fields = await invoke('modelFieldNames', { modelName: ANKI_MODEL.name });
        for (const [index, fieldName] of ANKI_MODEL.fields.entries()) {
          if (!fields.includes(fieldName)) await invoke('modelFieldAdd', { modelName: ANKI_MODEL.name, fieldName, index });
        }
        const templates = await invoke('modelTemplateNames', { modelName: ANKI_MODEL.name });
        for (const template of ANKI_MODEL.templates) {
          if (!templates.includes(template.Name)) await invoke('modelTemplateAdd', { modelName: ANKI_MODEL.name, template });
        }
      }
      await invoke('createDeck', { deck });
      if (!notes.length) return { added: 0, skipped: 0 };
      const addable = await invoke('canAddNotes', { notes });
      const fresh = notes.filter((_, i) => addable[i]);
      const ids = fresh.length ? await invoke('addNotes', { notes: fresh }) : [];
      const added = ids.filter(Boolean).length;
      return { added, skipped: notes.length - added };
    },
  };
}
