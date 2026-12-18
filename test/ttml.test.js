import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTtml, ttmlTime } from '../src/ttml.js';

test('TTML time expressions', () => {
  assert.equal(ttmlTime('00:00:01.234'), 1234);
  assert.equal(ttmlTime('01:02:03.5'), 3723500);
  assert.equal(ttmlTime('00:00:01:15', { frameRate: 30 }), 1500);
  assert.equal(ttmlTime('12.5s'), 12500);
  assert.equal(ttmlTime('1234ms'), 1234);
  assert.equal(ttmlTime('15000000t'), 1500, 'default tick rate is 10 MHz');
  assert.equal(ttmlTime('nonsense'), null);
});

test('Netflix-style DFXP with ticks, spans and line breaks', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate="10000000">
  <body><div>
    <p begin="20000000t" end="45000000t" region="r1"><span style="s1">Wie geht's</span><br/>dir &amp; ihm?</p>
    <p xml:id="p2" begin="50000000t" end="60000000t">  Gut,   danke.  </p>
    <p begin="1t" end="2t"></p>
  </div></body>
</tt>`;
  assert.deepEqual(parseTtml(xml), [
    { start: 2000, end: 4500, text: "Wie geht's\ndir & ihm?" },
    { start: 5000, end: 6000, text: 'Gut, danke.' },
  ]);
});

test('Prime-style TTML2 with clock times, dur and entities', () => {
  const xml = `<tt xmlns:tt="http://www.w3.org/ns/ttml"><tt:body><tt:div>
    <tt:p begin="00:00:03.000" dur="00:00:01.500">Caf&#233; &lt;3</tt:p>
  </tt:div></tt:body></tt>`;
  assert.deepEqual(parseTtml(xml), [{ start: 3000, end: 4500, text: 'Café <3' }]);
});
