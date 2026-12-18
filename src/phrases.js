// Phrase highlights for English learners: phrasal verbs (in any tense, with a pronoun object in the
// middle when separable: "figure it out") and common idioms, so a learner sees them as one unit.

const PHRASAL = `
ask out|back up|blow up|break down|break up|break in|bring up|bring back|call off|call back|calm down|carry on|catch up|check in|check out|
cheer up|come across|come back|come on|come up with|count on|cut off|deal with|do over|dress up|drop by|drop off|end up|fall apart|fall for|
figure out|fill in|fill out|find out|get along|get away|get back|get by|get in|get off|get on|get out|get over|get rid of|get up|give away|
give back|give in|give up|go ahead|go away|go back|go on|go out|go over|go through|grow up|hang on|hang out|hang up|hold on|hold up|hurry up|
keep on|keep up|kick out|knock out|lay off|let down|let go|log in|look after|look for|look forward to|look into|look out|look up|make out|
make up|mess up|mix up|move on|move out|open up|pass away|pass out|pay back|pick up|point out|pull over|put off|put on|put out|put up with|
run away|run into|run out of|set up|settle down|shake off|show off|show up|shut down|shut up|sit down|slow down|sort out|speak up|stand up|
stand for|stay up|stick around|take after|take away|take care of|take off|take on|take out|take over|tear up|think over|throw away|throw up|
try on|turn around|turn down|turn off|turn on|turn up|wake up|walk away|warm up|watch out|wear out|work out|wrap up|write down`;

const IDIOMS = `
by the way|at the end of the day|break a leg|call it a day|cut to the chase|get out of hand|hang in there|in the long run|
it's not rocket science|let the cat out of the bag|no big deal|once in a blue moon|on the other hand|out of the blue|piece of cake|
under the weather|what the hell|you know what|for good|in a nutshell|on purpose|by heart|so far|as well|at least|after all|in fact|
of course|no way|all of a sudden|for the time being|make sense|take it easy|keep in touch|it's up to you|never mind|the last straw`;

const IRREGULAR = {
  be: ['am', 'is', 'are', 'was', 'were', 'been', 'being'],
  blow: ['blew', 'blown'], break: ['broke', 'broken'], bring: ['brought'], catch: ['caught'], come: ['came'], cut: ['cut'],
  do: ['did', 'done', 'does'], fall: ['fell', 'fallen'], find: ['found'], get: ['got', 'gotten'], give: ['gave', 'given'],
  go: ['went', 'gone', 'goes'], grow: ['grew', 'grown'], hang: ['hung'], hold: ['held'], keep: ['kept'], lay: ['laid'],
  let: ['let'], make: ['made'], pay: ['paid'], put: ['put'], run: ['ran'], set: ['set'], shake: ['shook', 'shaken'],
  show: ['shown'], shut: ['shut'], sit: ['sat'], speak: ['spoke', 'spoken'], stand: ['stood'], stick: ['stuck'],
  take: ['took', 'taken'], tear: ['tore', 'torn'], think: ['thought'], throw: ['threw', 'thrown'], wake: ['woke', 'woken'],
  wear: ['wore', 'worn'], write: ['wrote', 'written'], deal: ['dealt'], drop: ['dropped', 'dropping'], log: ['logged', 'logging'],
};
const DOUBLE_FINAL = new Set(['get', 'put', 'run', 'cut', 'set', 'sit', 'shut', 'let', 'drop', 'log', 'mess', 'stop']);
const PARTICLES = new Set(['up', 'out', 'off', 'down', 'in', 'on', 'away', 'back', 'over', 'around']);
const OBJECT = "(?:it|them|him|her|me|us|you|this|that|everything|something)";

function forms(verb) {
  const out = new Set([verb, ...(IRREGULAR[verb] || [])]);
  const stem = verb.endsWith('e') ? verb.slice(0, -1) : verb;
  const doubled = DOUBLE_FINAL.has(verb) ? verb + verb.at(-1) : stem;
  out.add(/(s|sh|ch|x|o)$/.test(verb) ? `${verb}es` : verb.endsWith('y') && !/[aeiou]y$/.test(verb) ? `${verb.slice(0, -1)}ies` : `${verb}s`);
  out.add(`${doubled}ing`);
  if (!IRREGULAR[verb] || verb === 'drop' || verb === 'log') out.add(verb.endsWith('e') ? `${verb}d` : `${doubled}ed`);
  return [...out];
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]");

const PATTERNS = [
  ...PHRASAL.split('|').map((p) => p.trim()).filter(Boolean).map((phrase) => {
    const [verb, ...rest] = phrase.split(' ');
    const separable = rest.length === 1 && PARTICLES.has(rest[0]);
    const tail = rest.map(esc).join('\\s+');
    const body = separable ? `(?:${OBJECT}\\s+)?${tail}` : tail;
    return { phrase, re: new RegExp(`(?<![\\p{L}'])(?:${forms(verb).map(esc).join('|')})\\s+${body}(?![\\p{L}])`, 'giu') };
  }),
  ...IDIOMS.split('|').map((p) => p.trim()).filter(Boolean).map((phrase) => ({
    phrase,
    re: new RegExp(`(?<![\\p{L}])${phrase.split(' ').map(esc).join('\\s+')}(?![\\p{L}])`, 'giu'),
  })),
];

/** @returns {{start: number, end: number, phrase: string}[]} sorted, non-overlapping (longest wins) */
export function findPhrases(text, lang) {
  if (!String(lang).startsWith('en')) return [];
  const hits = [];
  for (const { phrase, re } of PATTERNS) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) hits.push({ start: m.index, end: m.index + m[0].length, phrase });
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  for (const h of hits) if (!out.length || h.start >= out.at(-1).end) out.push(h);
  return out;
}
