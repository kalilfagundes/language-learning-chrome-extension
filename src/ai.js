// Optional engines that need the learner's own API key:
//  - Claude (Anthropic Messages API): subtitle translation, word explanations in context,
//    grammar breakdowns and video summaries.
//  - DeepL: subtitle translation.
// Raw fetch rather than the Anthropic SDK: this code also runs inside the browser extension,
// which has no bundler or npm dependencies.

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const LINES_PER_BATCH = 100;

export function createClaude({ apiKey, model = 'claude-opus-5-5', fetchImpl = (...a) => fetch(...a) }) {
  // Server-side refusal fallback; Claude Haiku 5.5 has none.
  const fallback = model !== 'claude-haiku-5-5';

  async function complete({ system, user, messages, maxTokens = 4000, format }) {
    const body = {
      model,
      max_tokens: maxTokens,
      system,
      messages: messages || [{ role: 'user', content: user }],
      output_config: { effort: 'low', ...(format ? { format } : {}) },
      ...(fallback ? { fallbacks: 'default' } : {}),
    };
    const headers = {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
      // Requests come from the extension (a browser context), not a server.
      'anthropic-dangerous-direct-browser-access': 'true',
      ...(fallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
    };
    const res = await fetchImpl(ANTHROPIC_URL, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Claude API ${res.status}: ${data?.error?.message || 'request failed'}`);
    if (data.stop_reason === 'refusal') throw new Error('Claude declined this request.');
    return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  }

  const tutor = (learn, native) =>
    `You are a friendly language tutor. The learner is studying ${learn} and their native language is ${native}. ` +
    `Answer in ${native}, briefly and concretely, using plain text without Markdown headings.`;

  return {
    complete,

    explainWord: (word, sentence, learn, native) =>
      complete({
        system: tutor(learn, native),
        user:
          `Explain the ${learn} word or phrase "${word}" as it is used in this sentence from a film or series:\n"${sentence}"\n` +
          'Give: its meaning here, part of speech, register (formal, slang, etc.), and one short new example sentence in ' +
          `${learn} with its translation. Under 90 words.`,
        maxTokens: 1000,
      }),

    grammar: (sentence, learn, native) =>
      complete({
        system: tutor(learn, native),
        user:
          `Break down the grammar of this ${learn} sentence from a film or series:\n"${sentence}"\n` +
          'Cover the sentence structure, verb tenses, key phrases or idioms, and anything a learner would find tricky. ' +
          'Use a short list. Under 150 words.',
        maxTokens: 1500,
      }),

    summarize: (transcript, learn, native) =>
      complete({
        system: tutor(learn, native),
        user:
          `Here is the ${learn} transcript of a film or episode. Write in ${native}: a 3-sentence overview, 5 key moments ` +
          `as a list, and 10 useful ${learn} expressions from it with their meaning.\n\n${transcript}`,
        maxTokens: 4000,
      }),

    ask: (question, transcript, learn, native) =>
      complete({
        system: tutor(learn, native),
        user: `Transcript of the film or episode the learner is watching (${learn}):\n${transcript}\n\nQuestion from the learner: ${question}`,
        maxTokens: 2000,
      }),

    /**
     * One turn of a spoken role-play. `history` alternates assistant/user, newest last.
     * Returns { reply (in the learned language), translation, correction (of the learner's last message, or '') }.
     */
    async talk({ scene, history, learn, native, level = 'intermediate' }) {
      // The Messages API conversation must open with a user turn.
      const messages = history[0]?.role === 'user' ? history : [{ role: 'user', content: '(Start the conversation.)' }, ...history];
      const text = await complete({
        system:
          `You are a conversation partner helping someone practise spoken ${learn} (level: ${level}). Scene: ${scene}. ` +
          `Stay in character and reply in natural, spoken ${learn}, one to three short sentences, ending with a question that keeps the conversation going. ` +
          `Also give a ${native} translation of your reply, and, if the learner's last message had a mistake or sounded unnatural, ` +
          `a short correction in ${native} quoting the better ${learn} phrasing; otherwise an empty string.`,
        messages,
        maxTokens: 2000,
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: { reply: { type: 'string' }, translation: { type: 'string' }, correction: { type: 'string' } },
            required: ['reply', 'translation', 'correction'],
            additionalProperties: false,
          },
        },
      });
      return JSON.parse(text);
    },

    async romanizeLines(lines, learn) {
      const out = [];
      for (let i = 0; i < lines.length; i += LINES_PER_BATCH) {
        const batch = lines.slice(i, i + LINES_PER_BATCH);
        const text = await complete({
          system:
            `You write the pronunciation of ${learn} subtitle lines in Latin letters for learners: pinyin with tone marks for Chinese, ` +
            'Hepburn romaji for Japanese (kanji read in context), Revised Romanization for Korean, standard transliteration otherwise. ' +
            'Return exactly one romanized line per input line, in order.',
          user: `Romanize the "lines" array.\n${JSON.stringify({ lines: batch })}`,
          maxTokens: 16000,
          format: {
            type: 'json_schema',
            schema: {
              type: 'object',
              properties: { romanized: { type: 'array', items: { type: 'string' } } },
              required: ['romanized'],
              additionalProperties: false,
            },
          },
        });
        const { romanized } = JSON.parse(text);
        if (!Array.isArray(romanized) || romanized.length !== batch.length) throw new Error('Claude returned a different number of lines');
        out.push(...romanized);
      }
      return out;
    },

    async translateLines(lines, learn, native) {
      const out = [];
      for (let i = 0; i < lines.length; i += LINES_PER_BATCH) {
        const batch = lines.slice(i, i + LINES_PER_BATCH);
        const text = await complete({
          system:
            `You translate film and TV subtitles from ${learn} to ${native}. Translate each line as a natural, complete ` +
            'sentence that fits the scene, keeping the meaning of the dialogue. Return exactly one translation per input line, in order.',
          user: `Translate the "lines" array.\n${JSON.stringify({ lines: batch })}`,
          maxTokens: 16000,
          format: {
            type: 'json_schema',
            schema: {
              type: 'object',
              properties: { translations: { type: 'array', items: { type: 'string' } } },
              required: ['translations'],
              additionalProperties: false,
            },
          },
        });
        const { translations } = JSON.parse(text);
        if (!Array.isArray(translations) || translations.length !== batch.length) {
          throw new Error('Claude returned a different number of lines');
        }
        out.push(...translations);
      }
      return out;
    },
  };
}

// ---------- DeepL ----------
const DEEPL_TARGET = { en: 'EN-US', pt: 'PT-BR', 'zh-CN': 'ZH-HANS', 'zh-TW': 'ZH-HANT' };
const DEEPL_BATCH = 50;

export function createDeepL({ apiKey, fetchImpl = (...a) => fetch(...a) }) {
  const url = apiKey.endsWith(':fx') ? 'https://api-free.deepl.com/v2/translate' : 'https://api.deepl.com/v2/translate';
  return async function translate(texts, from, to) {
    const out = [];
    for (let i = 0; i < texts.length; i += DEEPL_BATCH) {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `DeepL-Auth-Key ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: texts.slice(i, i + DEEPL_BATCH),
          ...(from === 'auto' ? {} : { source_lang: from.split('-')[0].toUpperCase() }),
          target_lang: DEEPL_TARGET[to] || to.split('-')[0].toUpperCase(),
        }),
      });
      if (!res.ok) throw new Error(`DeepL HTTP ${res.status}`);
      const data = await res.json();
      out.push(...data.translations.map((t) => t.text));
    }
    return out;
  };
}
