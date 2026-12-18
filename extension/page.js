// Web-page helper (every site except the Stremio player; on YouTube it steps aside for the player overlay):
//  - select text → 🎓 button → translation, definition, save, listen   (Alt+D translates the selection directly)
//  - saved words are highlighted on the page, hover one to see its translation
//  - Alt+E or the floating 🎓 button: bilingual page (paragraphs already in your language are skipped)
//  - Alt+T: translate only the paragraph under the mouse
(() => {
  if (/(^|\.)(web\.stremio\.com|app\.strem\.io)$/.test(location.hostname)) return;
  const P = 'sllp';
  // The video overlay (YouTube) has its own word lookup and shortcuts: leave its subtitles and popups alone.
  const OVERLAY = '.sll-root, .sll-tip';

  function call(type, payload = {}) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type, ...payload }, (res) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (res?.ok) resolve(res.data);
        else reject(new Error(res?.error || 'request failed'));
      });
    });
  }
  // The page shares this DOM: it can build our classes and dispatch synthetic clicks and keys.
  // Only real user input may drive lookups, saves, removals and paid translations.
  const trusted = (handler) => (e) => {
    if (e?.isTrusted) return handler(e);
  };
  const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
  const el = (tag, className = '', text = '') => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };

  const style = el('style');
  style.textContent = `
  /* Sites with universal rules (* { font-size: ... }) would otherwise resize the card's inner elements. */
  .${P}-tip * { font-size: inherit; line-height: inherit; }
  .${P}-btn { position: absolute; z-index: 2147483000; width: 30px; height: 30px; border-radius: 50%; border: 1px solid rgba(255,255,255,.15);
    background: #18191d; color: #fff; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.3); font-size: 15px; line-height: 28px; text-align: center; padding: 0; }
  .${P}-tip { position: absolute; z-index: 2147483001; width: 340px; max-width: calc(100vw - 16px); background: rgba(24,25,29,.97); color: #f4f5f7;
    border: 1px solid rgba(255,255,255,.1); border-radius: 16px; padding: 14px; box-shadow: 0 18px 50px rgba(0,0,0,.4);
    font: 14px/1.45 Inter, system-ui, 'Segoe UI', sans-serif; text-align: left; backdrop-filter: blur(12px); }
  .${P}-tip b { display: block; font-size: 19px; font-weight: 700; }
  .${P}-tip .ph { color: #a3a8b3; font-weight: 400; font-size: 13px; margin-left: 8px; }
  .${P}-tip .tr { margin: 6px 0 8px; font-size: 16px; }
  .${P}-tip ul { list-style: none; margin: 0 0 10px; padding: 0; font-size: 13px; color: #d5d8de; }
  .${P}-tip li { margin: 4px 0; }
  .${P}-tip .pos { display: inline-block; font-size: 11px; padding: 0 6px; border-radius: 6px; margin-right: 6px; background: rgba(98,182,255,.16); color: #8cc8ff; }
  .${P}-tip button { font: 13px Inter, system-ui, sans-serif; background: rgba(255,255,255,.07); color: #f4f5f7; border: 1px solid rgba(255,255,255,.1);
    border-radius: 9px; padding: 5px 10px; cursor: pointer; margin-right: 4px; }
  .${P}-tip button.saved { background: #ffc862; color: #17130a; border-color: #ffc862; }
  .${P}-tip .links { margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,.08); font-size: 12px; }
  .${P}-tip .links a { color: #a3a8b3; margin-right: 10px; text-decoration: none; }
  mark.${P}-hl { background: rgba(255,200,98,.28); color: inherit; border-bottom: 2px solid #f5b800; padding: 0 1px; border-radius: 2px; cursor: help; }
  .${P}-pt { color: #6b7280; font-size: .93em; margin: 4px 0 12px; border-left: 3px solid #ffc862; padding-left: 10px; }
  .${P}-fab { position: fixed; right: 18px; bottom: 18px; z-index: 2147482999; width: 46px; height: 46px; border-radius: 50%; border: 1px solid rgba(255,255,255,.14);
    background: #18191d; color: #fff; font-size: 20px; cursor: pointer; box-shadow: 0 10px 28px rgba(0,0,0,.3); transition: transform .15s; }
  .${P}-fab:hover { transform: scale(1.06); }
  .${P}-fab.on { background: #ffc862; color: #17130a; }
  .${P}-fab::after { content: attr(data-tip); position: absolute; right: 54px; top: 50%; transform: translateY(-50%); white-space: nowrap; font: 12px system-ui, sans-serif;
    background: #18191d; color: #fff; padding: 5px 9px; border-radius: 8px; opacity: 0; pointer-events: none; transition: opacity .15s; }
  .${P}-fab:hover::after { opacity: 1; }
  `;
  document.documentElement.append(style);

  let settings = null;
  let saved = new Map(); // word → translation
  const ready = (async () => {
    settings = await call('settings');
    saved = new Map((await call('vocab')).map((w) => [w.word, w.translation]));
  })().catch(() => {});

  // ---------- lookup tooltip ----------
  let tip = null;
  let btn = null;
  const closeAll = () => {
    tip?.remove();
    btn?.remove();
    tip = btn = null;
  };

  async function speak(text) {
    try {
      await new Audio(await call('tts', { text })).play(); // spoken in the language being learned
    } catch {
      /* optional */
    }
  }

  async function lookUp(text, x, y, context) {
    await ready;
    closeAll();
    tip = el('div', `${P}-tip`);
    tip.style.left = `${Math.max(8, Math.min(x - 170, scrollX + innerWidth - 380))}px`;
    tip.style.top = `${y + 10}px`;
    const head = el('b', '', text);
    const tr = el('div', 'tr', '…');
    const isSaved = saved.has(text.toLowerCase());
    const save = el('button', isSaved ? 'saved' : '', isSaved ? '★ Saved' : '☆ Save');
    const listen = el('button', '', '🔊');
    const extra = el('div');
    tip.append(head, tr, save, listen, extra);
    document.body.append(tip);
    let translation = '';
    listen.onclick = trusted(() => speak(text));
    let saving = false;
    save.onclick = trusted(async () => {
      if (saving) return;
      saving = true;
      try {
        const key = text.toLowerCase();
        if (saved.has(key)) {
          // "★ Saved" takes the word out again, and its highlights with it.
          await call('remove', { word: text });
          saved.delete(key);
          document.querySelectorAll(`mark.${P}-hl`).forEach((m) => m.textContent.toLowerCase() === key && m.replaceWith(m.textContent));
          save.textContent = '☆ Save';
          save.className = '';
        } else {
          const entry = await call('save', { entry: { word: text, translation, context, source: location.href } });
          saved.set(entry.word, entry.translation);
          save.textContent = '★ Saved';
          save.className = 'saved';
        }
      } catch (err) {
        save.textContent = `⚠ ${err.message}`;
      }
      saving = false;
    });
    try {
      translation = await call('translate', { q: text, from: 'auto' });
      tr.textContent = translation;
    } catch (err) {
      tr.textContent = err.message;
    }
    if (!/\s/.test(text)) {
      call('define', { word: text })
        .then((d) => {
          if (d.phonetic) head.append(el('span', 'ph', d.phonetic));
          if (d.senses?.length) {
            const ul = el('ul');
            for (const s of d.senses.slice(0, 3)) {
              const li = el('li');
              li.append(el('span', 'pos', s.partOfSpeech.toLowerCase()), s.definition);
              ul.append(li);
            }
            extra.append(ul);
          }
          const links = el('div', 'links');
          for (const l of d.links || []) {
            const a = el('a', '', l.name);
            a.href = l.url;
            a.target = '_blank';
            a.rel = 'noopener';
            links.append(a);
          }
          extra.append(links);
        })
        .catch(() => {});
    }
  }

  function selectionInfo() {
    const sel = getSelection();
    const text = sel?.toString().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 500 || sel.isCollapsed) return null;
    const node = sel.anchorNode?.parentElement;
    if (node?.closest(`.${P}-tip, ${OVERLAY}, ${EDITABLE}`)) return null;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    return { text, x: r.left + scrollX + r.width / 2, y: r.bottom + scrollY, context: node?.textContent?.trim().slice(0, 300) || '' };
  }

  document.addEventListener('mouseup', trusted((e) => {
    if (e.target.closest?.(`.${P}-tip, .${P}-btn, ${OVERLAY}`)) return;
    setTimeout(async () => {
      await ready;
      const info = selectionInfo();
      if (!info) return;
      if (settings?.selectTranslate === false) return;
      closeAll();
      btn = el('button', `${P}-btn`, '🎓');
      btn.title = 'Translate (Alt+D)';
      btn.style.left = `${info.x - 14}px`;
      btn.style.top = `${info.y + 6}px`;
      btn.onmousedown = (ev) => ev.preventDefault();
      btn.onclick = trusted(() => lookUp(info.text, info.x, info.y, info.context));
      document.body.append(btn);
    }, 10);
  }));
  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest?.(`.${P}-tip, .${P}-btn`)) closeAll();
  });

  // ---------- highlight saved words ----------
  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  async function highlightSaved() {
    await ready;
    if (!settings?.highlightPages || !saved.size) return;
    const words = [...saved.keys()].filter((w) => w.length > 1).sort((a, b) => b.length - a.length);
    if (!words.length) return; // an empty alternation would match the empty string everywhere
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${words.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n.parentElement?.closest(`script, style, noscript, template, ${EDITABLE}, code, pre, mark.${P}-hl, .${P}-tip, ${OVERLAY}`) ||
        // Hidden text is never highlighted: a page could otherwise plant a word list and read back which ones are saved.
        n.parentElement?.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    const nodes = [];
    for (let n = walker.nextNode(); n && nodes.length < 5000; n = walker.nextNode()) if (pattern.test(n.nodeValue)) nodes.push(n);
    const global = new RegExp(pattern.source, 'giu');
    for (const node of nodes) {
      const frag = document.createDocumentFragment();
      let last = 0;
      for (const m of node.nodeValue.matchAll(global)) {
        frag.append(node.nodeValue.slice(last, m.index));
        frag.append(el('mark', `${P}-hl`, m[0])); // no title: the translation stays out of the page's reach
        last = m.index + m[0].length;
      }
      frag.append(node.nodeValue.slice(last));
      node.replaceWith(frag);
    }
  }
  document.addEventListener(
    'click',
    trusted((e) => {
      const mark = e.target.closest?.(`mark.${P}-hl`);
      if (!mark) return;
      const r = mark.getBoundingClientRect();
      lookUp(mark.textContent, r.left + scrollX + r.width / 2, r.bottom + scrollY, mark.parentElement?.textContent?.slice(0, 300) || '');
    }),
  );

  // Hovering a highlighted word shows its translation in a closed shadow root the page cannot read.
  let hoverHost = null;
  let hoverBox = null;
  function showHover(mark) {
    const translation = saved.get(mark.textContent.toLowerCase());
    if (!translation) return;
    if (!hoverHost) {
      hoverHost = el('div');
      const root = hoverHost.attachShadow({ mode: 'closed' });
      hoverBox = document.createElement('div');
      hoverBox.style.cssText =
        'position:absolute;z-index:2147483002;max-width:280px;background:#18191d;color:#f4f5f7;font:13px/1.4 system-ui,sans-serif;padding:5px 9px;border-radius:8px;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.3)';
      root.append(hoverBox);
    }
    const r = mark.getBoundingClientRect();
    hoverBox.textContent = translation;
    hoverHost.style.cssText = `position:absolute;left:${r.left + scrollX}px;top:${r.bottom + scrollY + 4}px;z-index:2147483002`;
    document.body.append(hoverHost);
  }
  document.addEventListener(
    'mouseover',
    trusted((e) => {
      const mark = e.target.closest?.(`mark.${P}-hl`);
      if (mark) showHover(mark);
      else hoverHost?.remove();
    }),
    { passive: true },
  );
  if (document.readyState === 'complete') setTimeout(highlightSaved, 800);
  else addEventListener('load', () => setTimeout(highlightSaved, 800));

  // ---------- bilingual page ----------
  let bilingual = false;
  let bilingualRun = 0; // turning it off and on again stops the older run, so paragraphs are not translated twice
  async function toggleBilingual() {
    bilingual = !bilingual;
    const run = ++bilingualRun;
    fab?.classList.toggle('on', bilingual);
    if (!bilingual) {
      document.querySelectorAll(`.${P}-pt`).forEach((n) => n.remove());
      return;
    }
    const blocks = [...document.querySelectorAll('p, li, h1, h2, h3, h4, blockquote, figcaption, dd')].filter((b) => {
      const text = b.innerText?.trim() || '';
      const translated = b.matches('li, dd') ? b.querySelector(`:scope > .${P}-pt`) : b.nextElementSibling?.classList.contains(`${P}-pt`);
      return text.length > 15 && text.length < 4000 && !translated && !b.closest(`.${P}-tip, ${OVERLAY}, ${EDITABLE}, nav, footer, header, script, style`) && !b.querySelector('p, li');
    });
    for (let i = 0; i < blocks.length && bilingual && run === bilingualRun; i += 40) {
      const batch = blocks.slice(i, i + 40);
      try {
        const out = await call('translateMany', { texts: batch.map((b) => b.innerText.trim()), from: 'auto' });
        batch.forEach((b, k) => {
          const same = out[k] && out[k].trim().toLowerCase() === b.innerText.trim().toLowerCase();
          if (!bilingual || run !== bilingualRun || !out[k] || same) return; // already in the reader's language
          const done = b.matches('li, dd') ? b.querySelector(`:scope > .${P}-pt`) : b.nextElementSibling?.classList.contains(`${P}-pt`);
          if (done) return;
          const t = el('div', `${P}-pt`, out[k]);
          if (b.matches('li, dd')) b.append(t);
          else b.after(t);
        });
      } catch (err) {
        console.warn('[Language Learning] page translation', err);
        break;
      }
    }
  }

  // Floating button: one click for a bilingual page.
  let fab = null;
  ready.then(() => {
    if (settings?.floatingButton === false || window.top !== window) return;
    fab = el('button', `${P}-fab`, '🎓');
    fab.dataset.tip = 'Bilingual page (Alt+E)';
    fab.onclick = trusted(() => toggleBilingual());
    document.body.append(fab);
  });

  // Alt+T: translate just the paragraph under the mouse (press again to remove it).
  let hovered = null;
  const translating = new WeakSet(); // Alt+T pressed twice quickly translates once
  document.addEventListener('mouseover', trusted((e) => (hovered = e.target)), { passive: true });
  async function translateHovered() {
    const block = hovered?.closest?.('p, li, h1, h2, h3, h4, h5, blockquote, figcaption, dd, td, article div, section div');
    if (!block || block.closest(`.${P}-tip, ${OVERLAY}, ${EDITABLE}`) || translating.has(block)) return;
    const next = block.matches('li, dd, td') ? block.querySelector(`:scope > .${P}-pt`) : block.nextElementSibling;
    if (next?.classList.contains(`${P}-pt`)) return next.remove();
    const text = block.innerText?.trim();
    if (!text || text.length > 5000) return;
    translating.add(block);
    let out;
    try {
      [out] = await call('translateMany', { texts: [text], from: 'auto' });
    } finally {
      translating.delete(block);
    }
    if (!out || out.trim().toLowerCase() === text.toLowerCase()) return;
    const t = el('div', `${P}-pt`, out);
    if (block.matches('li, dd, td')) block.append(t);
    else block.after(t);
  }

  document.addEventListener(
    'keydown',
    trusted((e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      // On a Mac, Option+E / Option+T type characters (é, €, †): never steal them from a text field.
      if (e.target?.closest?.(EDITABLE) || e.isComposing) return;
      if (e.code === 'KeyT') {
        e.preventDefault();
        translateHovered();
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        toggleBilingual();
      } else if (e.code === 'KeyD') {
        const info = selectionInfo();
        if (!info) return;
        e.preventDefault();
        lookUp(info.text, info.x, info.y, info.context);
      }
    }),
    true,
  );
})();
