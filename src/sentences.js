// "Whole sentence" line mode: join cues that split one sentence across several lines.

const SENTENCE_END = /[.!?…。！？]["'”’)\]]*$/;
const MAX_GAP_MS = 1500;
const MAX_DURATION_MS = 12000;
const MAX_CHARS = 220;

export function mergeIntoSentences(cues) {
  const out = [];
  let current = null;
  for (const cue of cues) {
    if (current && canAppend(current, cue)) {
      current = { start: current.start, end: cue.end, text: join(current.text, cue.text) };
    } else {
      if (current) out.push(current);
      current = { ...cue };
    }
  }
  if (current) out.push(current);
  return out;
}

const TRAILING_ELLIPSIS = /(\.\.\.|…)$/;
const LEADING_ELLIPSIS = /^(\.\.\.|…)\s*/;

function join(a, b) {
  if (TRAILING_ELLIPSIS.test(a) && LEADING_ELLIPSIS.test(b)) {
    return `${a.replace(TRAILING_ELLIPSIS, '')} ${b.replace(LEADING_ELLIPSIS, '')}`;
  }
  return `${a} ${b}`;
}

function canAppend(current, next) {
  const continued = TRAILING_ELLIPSIS.test(current.text) && LEADING_ELLIPSIS.test(next.text);
  if (SENTENCE_END.test(current.text) && !continued) return false;
  if (next.start - current.end > MAX_GAP_MS) return false;
  if (next.end - current.start > MAX_DURATION_MS) return false;
  if (current.text.length + next.text.length > MAX_CHARS) return false;
  // A new speaker line ("- Yes.") starts a new sentence.
  if (/^[-–—]\s/.test(next.text)) return false;
  return true;
}
