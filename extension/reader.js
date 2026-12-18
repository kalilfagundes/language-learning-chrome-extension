import { call } from './call.js';
import { readEpub, readDocx, readMobi, textToParagraphs } from './lib/epub.js';
import { parseSubtitles, plainText } from './lib/srt.js';
import { applyTheme, icon, el, button, toast, createSpeaker } from './theme.js';

const $ = (id) => document.getElementById(id);
const settings = await applyTheme();
const speak = createSpeaker(settings.learnIso);
let saved = new Set((await call('vocab')).map((w) => w.word));
const paintSaved = () => document.querySelectorAll('.w').forEach((s) => s.classList.toggle('saved', saved.has(s.textContent.toLowerCase())));
// Words saved or deleted elsewhere (Stremio, the Learning Center) update the highlights here.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !('vocab' in changes)) return;
  saved = new Set((changes.vocab.newValue || []).map((w) => w.word));
  paintSaved();
});
let book = null; // { title, chapters: [{ title, paragraphs }] }

$('open').append(icon('book'), 'Open book');
$('translate').append(icon('sparkle'), 'Translate chapter');

// ---------- opening books ----------
async function openFile(file) {
  const name = file.name.toLowerCase();
  const bytes = () => file.arrayBuffer().then((b) => new Uint8Array(b));
  if (name.endsWith('.epub')) book = await readEpub(await bytes());
  else if (name.endsWith('.docx')) book = await readDocx(await bytes());
  else if (/\.(mobi|azw3?|prc)$/.test(name)) book = await readMobi(await bytes());
  else if (/\.(srt|vtt)$/.test(name)) {
    const lines = parseSubtitles(await file.text()).map((c) => plainText(c.text));
    const paragraphs = [];
    for (let i = 0; i < lines.length; i += 6) paragraphs.push(lines.slice(i, i + 6).join(' ')); // script-like paragraphs
    book = { title: file.name, chapters: [{ title: file.name, paragraphs }] };
  } else {
    let text = await file.text();
    if (/\.html?$/.test(name)) text = new DOMParser().parseFromString(text, 'text/html').body.innerText;
    const paragraphs = textToParagraphs(text);
    const chapters = [];
    for (let i = 0; i < paragraphs.length; i += 60) chapters.push({ title: `Part ${chapters.length + 1}`, paragraphs: paragraphs.slice(i, i + 60) });
    book = { title: file.name, chapters };
  }
  if (!book.chapters.length) throw new Error('No text found in this file');
  book.title ||= file.name;
  document.title = `${book.title} · Reader`;
  const sel = $('chapter');
  sel.innerHTML = '';
  book.chapters.forEach((c, i) => sel.append(new Option(c.title || `Chapter ${i + 1}`, String(i))));
  sel.classList.remove('hidden');
  const last = Number(localStorage.getItem(`reader:${book.title}`)) || 0;
  sel.value = String(Math.min(last, book.chapters.length - 1));
  showChapter(Number(sel.value));
}

const tokens = (text) => [...new Intl.Segmenter(settings.learnIso, { granularity: 'word' }).segment(text)].map((s) => ({ text: s.segment, word: s.isWordLike }));

function showChapter(i) {
  localStorage.setItem(`reader:${book.title}`, i);
  $('chapter').value = String(i);
  const main = $('main');
  main.innerHTML = '';
  const article = el('article', 'book');
  const chapter = book.chapters[i];
  article.append(el('h2', '', chapter.title || book.title));
  for (const text of chapter.paragraphs) {
    const p = el('p', 'par');
    for (const t of tokens(text)) {
      if (!t.word) p.append(t.text);
      else {
        const s = el('span', 'w', t.text);
        if (saved.has(t.text.toLowerCase())) s.classList.add('saved');
        p.append(s);
      }
    }
    article.append(p, el('div', 'ptr'));
  }
  const pager = el('div', 'pager');
  pager.append(
    i > 0 ? button('← Previous', { onClick: () => showChapter(i - 1) }) : el('span'),
    i < book.chapters.length - 1 ? button('Next →', { className: 'btn primary', onClick: () => showChapter(i + 1) }) : el('span'),
  );
  article.append(pager);
  main.append(article);
  scrollTo(0, 0);
}

const pickFile = () => $('file').click();
$('open').onclick = pickFile;
$('pick').onclick = pickFile;
$('file').onchange = () => $('file').files[0] && openFile($('file').files[0]).catch((e) => toast(e.message, 4000));
$('chapter').onchange = () => showChapter(Number($('chapter').value));
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  $('drop')?.classList.add('over');
});
document.addEventListener('dragleave', () => $('drop')?.classList.remove('over'));
document.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (file) openFile(file).catch((err) => toast(err.message, 4000));
});

// ---------- bilingual chapter ----------
$('translate').onclick = async () => {
  if (!book) return toast('Open a book first');
  const pars = [...document.querySelectorAll('p.par')];
  const trs = [...document.querySelectorAll('.ptr')];
  $('translate').disabled = true;
  try {
    for (let i = 0; i < pars.length; i += 40) {
      const out = await call('translateMany', { texts: pars.slice(i, i + 40).map((p) => p.textContent), from: settings.learnIso });
      out.forEach((t, k) => (trs[i + k].textContent = t));
    }
  } catch (err) {
    toast(`Translation failed: ${err.message}`, 4000);
  } finally {
    $('translate').disabled = false;
  }
};
$('toggleTr').onchange = () => document.body.classList.toggle('hide-tr', !$('toggleTr').checked);

// ---------- word card ----------
let tip = null;
let tipFor = null;
let hoverTimer = null;
let hideTimer = null;

async function showTip(text, x, y, context) {
  clearTimeout(hideTimer);
  tip?.remove();
  tipFor = text;
  tip = el('div', 'wordcard');
  tip.style.left = `${Math.max(8, Math.min(x - 170, scrollX + innerWidth - 360))}px`;
  tip.style.top = `${y + 10}px`;
  const hd = el('div', 'hd');
  hd.append(el('span', 'word', text));
  const t = el('div', 'tr', '…');
  const senses = el('ul');
  const isSaved = saved.has(text.toLowerCase());
  const acts = el('div', 'acts');
  const save = button(isSaved ? 'Saved' : 'Save', { icon: 'star', className: `btn sm${isSaved ? ' saved' : ''}` });
  const extra = el('div');
  acts.append(save, button('Listen', { icon: 'speak', className: 'btn sm', onClick: () => speak(text) }));
  const explain = button('Explain', { icon: 'sparkle', className: 'btn sm' });
  acts.append(explain);
  tip.append(hd, t, senses, acts, extra);
  document.body.append(tip);
  tip.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  tip.addEventListener('mouseleave', () => hideTip());
  let translation = '';
  let saving = false;
  save.onclick = async () => {
    if (saving) return;
    saving = true;
    try {
      // "Saved" takes the word out again.
      if (saved.has(text.toLowerCase())) {
        await call('remove', { word: text });
        saved.delete(text.toLowerCase());
        save.lastChild.textContent = 'Save';
        save.classList.remove('saved');
      } else {
        const entry = await call('save', { entry: { word: text, translation, context, source: book?.title || '' } });
        saved.add(entry.word);
        save.lastChild.textContent = 'Saved';
        save.classList.add('saved');
      }
      paintSaved();
    } catch (err) {
      toast(err.message, 4000);
    }
    saving = false;
  };
  explain.onclick = async () => {
    const box = el('div', 'ai', 'Asking the AI tutor…');
    extra.append(box);
    try {
      box.textContent = await call('aiExplain', { word: text, sentence: context });
    } catch (err) {
      box.textContent = err.message;
    }
  };
  try {
    translation = await call('translate', { q: text });
    if (tipFor === text) t.textContent = translation;
  } catch (err) {
    t.textContent = err.message;
  }
  if (!/\s/.test(text)) {
    call('define', { word: text })
      .then((d) => {
        if (tipFor !== text) return;
        if (d.phonetic) hd.append(el('span', 'ph', d.phonetic));
        for (const s of (d.senses || []).slice(0, 3)) {
          const li = el('li');
          li.append(el('span', 'pos', s.partOfSpeech.toLowerCase()), s.definition);
          senses.append(li);
        }
        const links = el('div', 'links');
        for (const l of d.links || []) {
          const a = el('a', '', l.name);
          a.href = l.url;
          a.target = '_blank';
          links.append(a);
        }
        extra.append(links);
      })
      .catch(() => {});
  }
}

function hideTip(ms = 300) {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    tip?.remove();
    tip = tipFor = null;
  }, ms);
}

const hasSelection = () => !getSelection().isCollapsed && getSelection().toString().trim();

document.addEventListener('mouseover', (e) => {
  const w = e.target.closest?.('.w');
  if (!w || hasSelection()) return;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    const r = w.getBoundingClientRect();
    showTip(w.textContent, r.left + scrollX + r.width / 2, r.bottom + scrollY, w.parentElement.textContent);
  }, 200);
});
document.addEventListener('mouseout', (e) => {
  if (e.target.closest?.('.w')) {
    clearTimeout(hoverTimer);
    hideTip(400);
  }
});
document.addEventListener('mouseup', (e) => {
  if (e.target.closest?.('.wordcard, header')) return;
  setTimeout(() => {
    const sel = getSelection();
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 400 || sel.isCollapsed) return;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    showTip(text, r.left + scrollX + r.width / 2, r.bottom + scrollY, sel.anchorNode?.parentElement?.closest('p')?.textContent || '');
  }, 10);
});
