import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClaude, createDeepL } from '../src/ai.js';

function recorder(respond) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, body });
    return respond(body, calls.length);
  };
  return { calls, fetchImpl };
}

const textReply = (text) => Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

test('Claude: sends a Messages API request with the key, model, low effort and refusal fallback', async () => {
  const api = recorder(() => textReply('“Gorgeous” here means very beautiful.'));
  const claude = createClaude({ apiKey: 'sk-test', fetchImpl: api.fetchImpl });
  const out = await claude.explainWord('gorgeous', 'The weather is gorgeous.', 'English', 'Portuguese');
  assert.equal(out, '“Gorgeous” here means very beautiful.');
  const [call] = api.calls;
  assert.equal(call.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(call.headers['x-api-key'], 'sk-test');
  assert.equal(call.headers['anthropic-version'], '2026-10-21');
  assert.equal(call.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.equal(call.body.model, 'claude-opus-5-5');
  assert.equal(call.body.fallbacks, 'default');
  assert.equal(call.body.output_config.effort, 'low');
  assert.match(call.body.messages[0].content, /gorgeous/);
  assert.match(call.body.messages[0].content, /The weather is gorgeous\./);
  assert.match(call.body.system, /Portuguese/);
});

test('Claude: a refused request is an error, not an empty answer', async () => {
  const api = recorder(() => Response.json({ stop_reason: 'refusal', content: [], stop_details: { category: 'cyber' } }));
  const claude = createClaude({ apiKey: 'k', fetchImpl: api.fetchImpl });
  await assert.rejects(claude.grammar('Hi.', 'English', 'Portuguese'), /declined/);
});

test('Claude: translates subtitle lines as whole sentences in batches, one translation per line', async () => {
  const api = recorder((body) => {
    const { lines } = JSON.parse(body.messages[0].content.split('\n').pop());
    return textReply(JSON.stringify({ translations: lines.map((l) => `pt(${l})`) }));
  });
  const claude = createClaude({ apiKey: 'k', fetchImpl: api.fetchImpl });
  const lines = Array.from({ length: 250 }, (_, i) => `Line ${i}.`);
  const out = await claude.translateLines(lines, 'English', 'Portuguese');
  assert.equal(out.length, 250);
  assert.equal(out[249], 'pt(Line 249.)');
  assert.equal(api.calls.length, 3, 'batches of 100 lines');
  assert.equal(api.calls[0].body.output_config.format.type, 'json_schema');
});

test('DeepL: picks the free endpoint for :fx keys and maps language codes', async () => {
  const api = recorder((body) => Response.json({ translations: body.text.map((t) => ({ text: `pt(${t})` })) }));
  const deepl = createDeepL({ apiKey: 'abc:fx', fetchImpl: api.fetchImpl });
  const out = await deepl(['Hello.', 'Bye.'], 'en', 'pt');
  assert.deepEqual(out, ['pt(Hello.)', 'pt(Bye.)']);
  assert.equal(api.calls[0].url, 'https://api-free.deepl.com/v2/translate');
  assert.equal(api.calls[0].headers.Authorization, 'DeepL-Auth-Key abc:fx');
  assert.equal(api.calls[0].body.source_lang, 'EN');
  assert.equal(api.calls[0].body.target_lang, 'PT-BR');

  const pro = recorder((body) => Response.json({ translations: body.text.map((t) => ({ text: t })) }));
  await createDeepL({ apiKey: 'pro-key', fetchImpl: pro.fetchImpl })(['a'], 'zh-CN', 'en');
  assert.equal(pro.calls[0].url, 'https://api.deepl.com/v2/translate');
  assert.equal(pro.calls[0].body.source_lang, 'ZH');
  assert.equal(pro.calls[0].body.target_lang, 'EN-US');
});

test('DeepL: lets DeepL detect the source language for web pages', async () => {
  const api = recorder((body) => Response.json({ translations: body.text.map((t) => ({ text: t })) }));
  await createDeepL({ apiKey: 'k:fx', fetchImpl: api.fetchImpl })(['Bonjour'], 'auto', 'pt');
  assert.equal('source_lang' in api.calls[0].body, false);
});

test('Claude AI Talk: role-plays in the learned language and corrects the learner, as structured JSON', async () => {
  const api = recorder(() =>
    textReply(JSON.stringify({ reply: 'Sure! What would you like to drink?', translation: 'Claro! O que você gostaria de beber?', correction: '“I want a table” → “I’d like a table, please” sounds more polite.' })),
  );
  const claude = createClaude({ apiKey: 'k', fetchImpl: api.fetchImpl });
  const history = [
    { role: 'assistant', content: 'Good evening! Welcome to our restaurant.' },
    { role: 'user', content: 'I want a table.' },
  ];
  const turn = await claude.talk({ scene: 'Ordering at a restaurant', history, learn: 'English', native: 'Portuguese' });
  assert.equal(turn.reply, 'Sure! What would you like to drink?');
  assert.match(turn.correction, /I’d like a table/);
  const { body } = api.calls[0];
  assert.deepEqual(body.messages.map((m) => m.role), ['user', 'assistant', 'user'], 'conversation starts with a user turn');
  assert.match(body.system, /Ordering at a restaurant/);
  assert.equal(body.output_config.format.type, 'json_schema');
});

test('Claude: answers a question about the episode using its transcript', async () => {
  const api = recorder(() => textReply('Andy escapes through a tunnel.'));
  const claude = createClaude({ apiKey: 'k', fetchImpl: api.fetchImpl });
  const answer = await claude.ask('How does Andy escape?', 'Line one.\nLine two.', 'English', 'Portuguese');
  assert.equal(answer, 'Andy escapes through a tunnel.');
  assert.match(api.calls[0].body.messages[0].content, /Line two\./);
  assert.match(api.calls[0].body.messages[0].content, /How does Andy escape\?/);
});

test('Claude: romanizes subtitle lines (pinyin, kanji readings) one per line', async () => {
  const api = recorder((body) => {
    const { lines } = JSON.parse(body.messages[0].content.split('\n').pop());
    return textReply(JSON.stringify({ romanized: lines.map(() => 'nǐ hǎo') }));
  });
  const out = await createClaude({ apiKey: 'k', fetchImpl: api.fetchImpl }).romanizeLines(['你好', '你好'], 'Chinese (Simplified)');
  assert.deepEqual(out, ['nǐ hǎo', 'nǐ hǎo']);
  assert.match(api.calls[0].body.system, /pinyin/i);
});
