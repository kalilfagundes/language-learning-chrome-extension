// Compare what a learner typed (dictation) or said (shadowing) with the subtitle line.
// Words are matched in order (longest common subsequence), ignoring case and punctuation.
// Plain functions: the extension build also concatenates this into the content script.

function answerTokens(text) {
  return (String(text).match(/[\p{L}\p{M}\p{N}'’]+/gu) || []).map((raw) => ({ raw, norm: raw.toLowerCase().replace(/['’]/g, '') }));
}

/** @returns {{score: number, words: {word: string, ok: boolean}[]}} score is 0–100 */
export function checkAnswer(expected, given) {
  const want = answerTokens(expected);
  const got = answerTokens(given).map((t) => t.norm);
  const n = want.length;
  const m = got.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = want[i].norm === got[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const ok = new Array(n).fill(false);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (want[i].norm === got[j]) {
      ok[i] = true;
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  const hits = ok.filter(Boolean).length;
  return { score: n ? Math.round((hits / n) * 100) : 0, words: want.map((t, i) => ({ word: t.raw, ok: ok[i] })) };
}
