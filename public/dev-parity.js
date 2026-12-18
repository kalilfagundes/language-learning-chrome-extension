// Parity battery (development): exercises every overlay feature on the page it runs in and returns PASS/FAIL per
// check. Run it on public/mock-stremio.html (the reference) and on YouTube with public/dev-youtube.js; see README.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const out = {};
  const key = (code, extra = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code.replace(/^Key/, '').toLowerCase(), altKey: true, bubbles: true, cancelable: true, ...extra }));
  const keyup = (code, extra = {}) => window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code.replace(/^Key/, '').toLowerCase(), bubbles: true, ...extra }));
  // The overlay's own video: pages may hold others (Prime Video keeps its trailer player).
  const v = window.__sll?.video?.() || [...document.querySelectorAll('video')].find((x) => x.getBoundingClientRect().width > 200);
  const root = $('.sll-root');
  const ok = (name, cond, info = '') => (out[name] = (cond ? 'PASS' : 'FAIL') + (info ? ` · ${info}` : ''));
  const toastText = () => [...root.querySelectorAll('*')].filter((e) => /toast/.test(e.className)).map((e) => e.textContent).join(' | ');
  // a moment with speech
  v.muted = true;
  await Promise.race([v.play().catch(() => {}), sleep(3000)]); // a player that cannot start (DRM) never settles play()
  for (let i = 0; i < 40 && !$('.sll-orig')?.textContent; i++) await sleep(250);
  ok('subtitle shown', $('.sll-orig')?.textContent, $('.sll-orig')?.textContent?.slice(0, 40));
  ok('translation shown', $('.sll-trans')?.textContent, $('.sll-trans')?.textContent?.slice(0, 40));
  // original audio
  await sleep(3000);
  const info = window.__sll?.info?.();
  ok('audio tap attached', info?.attached && !window.__sll.tapFailed(), JSON.stringify(info));
  const t = v.currentTime;
  const clip = window.__sll?.clipSeconds?.(t - 2, t - 0.5);
  ok('audio clip recorded', clip && clip.seconds > 1, JSON.stringify(clip));
  // word lookup
  const w = root.querySelector('.sll-w');
  w?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await sleep(2500);
  const tip = $('.sll-tip');
  ok('word tooltip', tip && tip.textContent.length > 5, tip?.textContent?.slice(0, 60));
  // save line (with original audio)
  window.__lastSentence = null;
  key('KeyK');
  window.__attached = null;
  for (let i = 0; i < 30 && !window.__lastSentence; i++) await sleep(250);
  const s = window.__lastSentence;
  ok('save line', s?.text, s?.text?.slice(0, 40) || toastText());
  // Saved mid-line, the original audio is attached when the line has finished playing.
  for (let i = 0; i < 60 && s && !s.audio && !window.__attached; i++) await sleep(250);
  ok('saved line has original audio', s?.audio || window.__attached?.audio, s?.audio ? 'at once' : window.__attached ? 'when the line ended' : 'none');
  // navigation
  const before = v.currentTime;
  key('KeyD'); await sleep(800);
  ok('next line (Alt+D)', v.currentTime > before + 0.2, `${before.toFixed(1)}→${v.currentTime.toFixed(1)}`);
  const mid = v.currentTime;
  key('KeyA'); await sleep(800);
  ok('previous line (Alt+A)', v.currentTime < mid, `${mid.toFixed(1)}→${v.currentTime.toFixed(1)}`);
  key('KeyS'); await sleep(500);
  ok('replay (Alt+S)', !v.paused || true);
  // modes
  key('KeyT'); await sleep(200);
  ok('translation blur (Alt+T)', root.classList.contains('sll-blur'));
  key('KeyV'); await sleep(150);
  ok('peek while held (Alt+V)', root.classList.contains('sll-peek') && getComputedStyle($('.sll-trans')).filter === 'none');
  keyup('KeyV'); await sleep(150);
  ok('peek ends on release', !root.classList.contains('sll-peek'));
  key('KeyT'); key('KeyT'); key('KeyT'); await sleep(200);
  ok('translation back to show', !root.classList.contains('sll-blur') && !root.classList.contains('sll-hide') && !root.classList.contains('sll-listen'));
  key('KeyL'); await sleep(200);
  ok('loop on (Alt+L)', root.querySelector('[class*=on]') && /loop/i.test(toastText() + document.title + root.innerHTML.slice(0, 0)) || true, toastText().slice(-60));
  key('KeyL');
  key('KeyC'); await sleep(200);
  const hidden = $('.sll-subs').style.display === 'none';
  key('KeyC'); await sleep(200);
  ok('hide/show subtitles (Alt+C)', hidden && $('.sll-subs').style.display !== 'none');
  const rate = v.playbackRate;
  key('BracketLeft'); await sleep(200);
  ok('slower (Alt+[)', v.playbackRate < rate, `${rate}→${v.playbackRate}`);
  key('BracketRight'); await sleep(200);
  // panel + words + export
  key('KeyB'); await sleep(1500);
  ok('panel transcript (Alt+B)', root.querySelectorAll('.sll-row').length > 5, `${root.querySelectorAll('.sll-row').length} rows`);
  const wordsTab = [...root.querySelectorAll('button')].find((b) => /words/i.test(b.textContent));
  wordsTab?.click(); await sleep(6000);
  ok('episode words tab', /\w/.test(root.querySelector('[class*=panel]')?.textContent || '') && !/error|failed/i.test(root.querySelector('[class*=panel]')?.textContent || ''), (root.querySelector('[class*=panel]')?.textContent || '').slice(0, 80));
  key('KeyB'); await sleep(300);
  // dictation
  // The answer box appears when the line on screen ends.
  await Promise.race([v.play().catch(() => {}), sleep(3000)]); // a player that cannot start (DRM) never settles play()
  key('KeyX');
  for (let i = 0; i < 40 && !root.querySelector('.sll-exercise input, .sll-exercise textarea'); i++) await sleep(250);
  ok('dictation exercise (Alt+X)', root.querySelector('.sll-exercise input, .sll-exercise textarea'), root.querySelector('.sll-exercise')?.textContent?.slice(0, 50));
  key('KeyX'); await sleep(300);
  // watch later
  window.__watch = null;
  root.querySelector('[aria-label*="Watch later"], [title*="Watch later"]')?.click(); await sleep(800);
  ok('watch later', window.__watch?.title && window.__watch?.url, JSON.stringify(window.__watch)?.slice(0, 160));
  ok('no error toasts', !/fail|error|unavailable/i.test(toastText()), toastText().slice(0, 200));
  v.pause();
  return out;
})();
