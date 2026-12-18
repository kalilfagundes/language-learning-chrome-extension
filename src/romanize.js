// Local romanization for learners of Korean (Revised Romanization, syllable by syllable) and
// Japanese kana (Hepburn). Kanji and Chinese need a dictionary, so those go through the AI engine.

const KO_INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const KO_MEDIAL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const KO_FINAL = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];

function romanizeKorean(text) {
  return text.replace(/[가-힣]/g, (ch) => {
    const code = ch.charCodeAt(0) - 0xac00;
    return KO_INITIAL[Math.floor(code / 588)] + KO_MEDIAL[Math.floor((code % 588) / 28)] + KO_FINAL[code % 28];
  });
}

const KANA = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'wo', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
};
const SMALL_Y = { ゃ: 'a', ゅ: 'u', ょ: 'o' };

function romanizeKana(text) {
  // Katakana → hiragana, so one table covers both.
  const hira = text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  let out = '';
  let doubleNext = false;
  const chars = [...hira];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === 'っ') {
      doubleNext = true;
      continue;
    }
    if (c === 'ー') {
      out += out.match(/[aeiou]$/)?.[0] || '';
      continue;
    }
    let roman = KANA[c];
    if (roman === undefined) {
      out += c;
      doubleNext = false;
      continue;
    }
    const small = SMALL_Y[chars[i + 1]];
    if (small && roman.endsWith('i') && roman.length > 1) {
      // きょ → kyo, しょ → sho, ちょ → cho, じょ → jo
      roman = /^(shi|chi|ji)$/.test(roman) ? roman.slice(0, -1) + small : roman.slice(0, -1) + 'y' + small;
      i++;
    }
    if (doubleNext) roman = (roman.startsWith('ch') ? 't' : roman[0]) + roman;
    doubleNext = false;
    out += roman;
  }
  return out;
}

/** @returns {string|null} null when there is no local romanizer for the language */
export function romanize(text, lang) {
  const base = String(lang).split('-')[0];
  if (base === 'ko') return romanizeKorean(text);
  if (base === 'ja') return romanizeKana(text);
  return null;
}
