// Subtitle files that a video page hands over (YouTube, streaming sites): any supported format as cues.
// The background turns them into SRT once, so the transcript, word list, AI and export reuse one copy.
import { parseSubtitles } from './srt.js';
import { parseTtml } from './ttml.js';
import { parseYouTubeTimedText } from './youtube.js';

/** Sources whose file only the page can download (it needs the page's session or token). */
export const isPageSource = (src) => /^(yt|site):/.test(String(src || ''));

/** "ttml" | "json3" | "bilibili" | "vtt" (WebVTT and SRT share a parser), guessed from the content. */
export function sniffFormat(raw) {
  const text = String(raw || '').replace(/^\ufeff/, '').trimStart();
  const head = text.slice(0, 400);
  if (head.startsWith('<')) return 'ttml';
  if (head.startsWith('{') || head.startsWith('[')) {
    // YouTube's json3 is pretty-printed, and styled tracks list pens and window positions before "events".
    if (/"wireMagic"\s*:/.test(head) || /"events"\s*:\s*\[/.test(text)) return 'json3';
    if (/"body"\s*:/.test(head)) return 'bilibili';
    return 'json';
  }
  return 'vtt';
}

/** Cues from bilibili's JSON subtitles: { body: [{ from, to, content }] } in seconds. */
function parseBilibili(data) {
  return (data?.body || [])
    .filter((c) => c && String(c.content || '').trim())
    .map((c) => ({ start: Math.round(Number(c.from) * 1000), end: Math.round(Number(c.to) * 1000), text: String(c.content).trim() }));
}

/** Cues from a generic JSON caption list: [{ start|startTime|from, end|endTime|to, text|content }] (seconds or ms). */
function parseJsonList(data) {
  // edX transcripts: { start: [ms], end: [ms], text: [] } side by side.
  if (Array.isArray(data?.start) && Array.isArray(data?.text)) {
    return data.text
      .map((t, i) => ({ start: Math.round(Number(data.start[i])), end: Math.round(Number(data.end?.[i])), text: String(t || '').replace(/<[^>]+>/g, '').trim() }))
      .filter((c) => c.text && Number.isFinite(c.start) && Number.isFinite(c.end));
  }
  const list = Array.isArray(data) ? data : data?.captions || data?.subtitles || data?.cues || data?.body || [];
  const cues = list
    .map((c) => ({
      start: Number(c.start ?? c.startTime ?? c.startOfParagraph ?? c.from),
      end: Number(c.end ?? c.endTime ?? c.to ?? (c.start ?? c.startTime ?? 0) + (c.duration ?? 0)),
      text: String(c.text ?? c.content ?? '').trim(),
    }))
    .filter((c) => c.text && Number.isFinite(c.start) && Number.isFinite(c.end));
  // Seconds or milliseconds: a film-length list in seconds never passes 100 000.
  const seconds = cues.length && Math.max(...cues.map((c) => c.end)) < 100000 && cues.some((c) => c.end % 1 !== 0 || c.end < 20000);
  return cues.map((c) => (seconds ? { ...c, start: Math.round(c.start * 1000), end: Math.round(c.end * 1000) } : c));
}

export function captionCues(raw, format = sniffFormat(raw)) {
  switch (format) {
    case 'json3':
      return parseYouTubeTimedText(raw);
    case 'ttml':
    case 'dfxp':
    case 'xml':
      return parseTtml(raw);
    case 'bilibili':
      return parseBilibili(typeof raw === 'string' ? JSON.parse(raw) : raw);
    case 'json':
      return parseJsonList(typeof raw === 'string' ? JSON.parse(raw) : raw);
    default:
      return parseSubtitles(String(raw || ''));
  }
}
