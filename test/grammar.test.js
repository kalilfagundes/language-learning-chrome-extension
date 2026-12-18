import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFormOf, parseNounHeadword, articleFor, grammarLookup } from '../src/grammar.js';

// Trimmed from real en.wiktionary REST responses.
const FORM_OF_HAEUSER = {
  de: [
    {
      partOfSpeech: 'Noun',
      language: 'German',
      definitions: [
        {
          definition:
            '<span class="form-of-definition use-with-mention"><span class="inflection-of-conjoined"><a href="/wiki/Appendix:Glossary#nominative_case">nominative</a></span> <a href="/wiki/Appendix:Glossary#plural_number">plural</a> of <span class="form-of-definition-link"><i class="Latn mention" lang="de"><a rel="mw:WikiLink" href="/wiki/Haus#German" title="Haus">Haus</a></i></span></span>',
        },
      ],
    },
  ],
};
const LEMMA_HAUS = { de: [{ partOfSpeech: 'Noun', language: 'German', definitions: [{ definition: 'house' }] }] };

const section = (language, headword) =>
  `<section><h2 id="${language}">${language}</h2><section><h3 id="Noun">Noun</h3><p><span class="headword-line" data-mw='{}'>${headword}</span></p></section></section>`;
const HAUS_HTML =
  section('Old_High_German', '<strong class="Latn headword" lang="goh">hūs</strong><span> </span><span class="gender"><abbr>n</abbr></span>') +
  section(
    'German',
    '<strong class="Latn headword" lang="de">Haus</strong><span> </span><span class="gender"><abbr title="neuter gender">n</abbr></span> (<i><a href="./Appendix:Glossary#strong_declension">strong</a></i>, <i>genitive</i> <b class="Latn" lang="de"><a href="./Hauses#German">Hauses</a></b>, <i>plural</i> <b class="Latn" lang="de"><a href="./Häuser#German">Häuser</a></b>, <i>diminutive</i> <b class="Latn" lang="de"><a href="./Häuschen#German">Häuschen</a></b><span> </span><span class="gender"><abbr>n</abbr></span>)',
  );
const MAISON_HTML = section(
  'French',
  '<strong class="Latn headword" lang="fr">maison</strong><span> </span><span class="gender"><abbr>f</abbr></span> (<i>plural</i> <b class="Latn form-of lang-fr p-form-of" lang="fr"><a href="./maisons#French">maisons</a></b>)',
);

test('finds the dictionary form of an inflected word (plural, past tense…) in any language', () => {
  assert.equal(parseFormOf(FORM_OF_HAEUSER, 'de'), 'Haus');
  assert.equal(parseFormOf(LEMMA_HAUS, 'de'), null, 'already the dictionary form');
  assert.equal(parseFormOf(FORM_OF_HAEUSER, 'fr'), null, 'other language section');
});

test('reads gender and plural from the noun headword of the right language section', () => {
  assert.deepEqual(parseNounHeadword(HAUS_HTML, 'German'), { gender: 'n', plural: 'Häuser' });
  assert.deepEqual(parseNounHeadword(MAISON_HTML, 'French'), { gender: 'f', plural: 'maisons' });
  assert.equal(parseNounHeadword(MAISON_HTML, 'Spanish'), null);
});

test('turns gender into the article learners memorise, per language', () => {
  assert.equal(articleFor('de', 'n', 'Haus'), 'das');
  assert.equal(articleFor('de', 'm', 'Tisch'), 'der');
  assert.equal(articleFor('de', 'f', 'Zeit'), 'die');
  assert.equal(articleFor('fr', 'f', 'maison'), 'la');
  assert.equal(articleFor('fr', 'm', 'homme'), "l'", 'elision before a vowel or h');
  assert.equal(articleFor('es', 'm', 'perro'), 'el');
  assert.equal(articleFor('it', 'm', 'libro'), 'il');
  assert.equal(articleFor('it', 'm', 'studente'), 'lo');
  assert.equal(articleFor('it', 'f', 'amica'), "l'");
  assert.equal(articleFor('pt', 'f', 'casa'), 'a');
  assert.equal(articleFor('nl', 'n', 'huis'), 'het');
  assert.equal(articleFor('nl', 'c', 'man'), 'de');
  assert.equal(articleFor('ru', 'f', 'книга'), '', 'no articles: the gender label is shown instead');
});

test('looks up an inflected noun: dictionary form, article and plural', async () => {
  const pages = {
    'definition/H%C3%A4user': FORM_OF_HAEUSER,
    'html/Haus': HAUS_HTML,
  };
  const fetchImpl = async (url) => {
    const key = Object.keys(pages).find((k) => url.endsWith(k));
    if (!key) return { ok: false, json: async () => null, text: async () => '' };
    const body = pages[key];
    return { ok: true, json: async () => body, text: async () => body };
  };
  const info = await grammarLookup('Häuser', 'de', fetchImpl);
  assert.deepEqual(info, { lemma: 'Haus', gender: 'n', genderLabel: 'neuter', article: 'das', plural: 'Häuser' });
});

test('German nouns are found even when the subtitle word was lower-cased', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.endsWith('definition/Haus')) return { ok: true, json: async () => LEMMA_HAUS };
    if (url.endsWith('html/Haus')) return { ok: true, text: async () => HAUS_HTML };
    return { ok: false, json: async () => null, text: async () => '' };
  };
  const info = await grammarLookup('haus', 'de', fetchImpl);
  assert.equal(info.article, 'das');
  assert.equal(info.lemma, null);
});

test('a verb form gives its infinitive and no article', async () => {
  const ging = {
    de: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'first/third-person singular preterite of <span class="form-of-definition-link"><i lang="de"><a href="/wiki/gehen#German">gehen</a></i></span>' }] }],
  };
  const fetchImpl = async (url) => (url.endsWith('definition/ging') ? { ok: true, json: async () => ging } : { ok: false, json: async () => null, text: async () => '' });
  assert.deepEqual(await grammarLookup('ging', 'de', fetchImpl), { lemma: 'gehen', gender: '', genderLabel: '', article: '', plural: '' });
});

// ---------- separable verbs (German, Dutch) ----------
import { separableCandidates, separableLookup } from '../src/grammar.js';

test('pairs a verb with the particle that ends its clause', () => {
  assert.deepEqual(separableCandidates('Wann fängt der Film an?', 'fängt', 'de'), [{ verb: 'fängt', particle: 'an' }]);
  // Hovering the particle: the finite verb is usually second, or first in questions and commands.
  assert.deepEqual(separableCandidates('Ich rufe dich morgen an.', 'an', 'de'), [{ verb: 'rufe', particle: 'an' }], 'adverbs and pronouns are skipped');
  assert.deepEqual(separableCandidates('Komm doch mit, bitte.', 'Komm', 'de'), [{ verb: 'Komm', particle: 'mit' }]);
  assert.deepEqual(separableCandidates('Hij belt me morgen op.', 'belt', 'nl'), [{ verb: 'belt', particle: 'op' }]);
  assert.deepEqual(separableCandidates('Ich gehe nach Hause.', 'gehe', 'de'), [], 'the clause does not end with a particle');
  assert.deepEqual(separableCandidates('Wann fängt der Film an?', 'fängt', 'fr'), [], 'only languages with separable verbs');
  assert.deepEqual(separableCandidates('Er kommt an, wenn er kann.', 'kann', 'de'), [], 'another clause');
});

test('finds the separable verb by checking which combination Wiktionary knows', async () => {
  const pages = {
    'definition/f%C3%A4ngt': { de: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'third-person singular present of <span class="form-of-definition-link"><a href="/wiki/fangen">fangen</a></span>' }] }] },
    'definition/anfangen': { de: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'to begin, start' }] }] },
    'definition/rufe': { de: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'first-person singular present of <span class="form-of-definition-link"><a href="/wiki/rufen">rufen</a></span>' }] }] },
    'definition/anrufen': { de: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'to call (on the phone)' }] }] },
  };
  const fetchImpl = async (url) => {
    const key = Object.keys(pages).find((k) => url.endsWith(k));
    return key ? { ok: true, json: async () => pages[key] } : { ok: false, json: async () => null };
  };
  assert.deepEqual(await separableLookup('Wann fängt der Film an?', 'fängt', 'de', fetchImpl), { infinitive: 'anfangen', verb: 'fängt', particle: 'an' });
  assert.deepEqual(await separableLookup('Ich rufe dich morgen an.', 'an', 'de', fetchImpl), { infinitive: 'anrufen', verb: 'rufe', particle: 'an' });
  assert.equal(await separableLookup('Ich gehe nach Hause.', 'gehe', 'de', fetchImpl), null);
});
