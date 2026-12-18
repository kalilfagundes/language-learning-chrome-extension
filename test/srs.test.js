import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler, schedule, isDue, GRADES, RATING } from '../src/srs.js';

// Expected values are the official ones from py-fsrs (open-spaced-repetition/py-fsrs, tests/test_basic.py),
// with its defaults: FSRS-6 parameters, learning steps 1 min + 10 min, relearning step 10 min, retention 0.9.
const DAY = 86400000;
const START = Date.UTC(2022, 10, 29, 12, 30, 0); // datetime(2022, 11, 29, 12, 30, 0, 0, timezone.utc)
const { again: AGAIN, hard: HARD, good: GOOD, easy: EASY } = RATING;

test('py-fsrs test_review_card: Good×6, Again×2, Good×5 gives the official intervals', () => {
  const scheduler = createScheduler();
  const ratings = [GOOD, GOOD, GOOD, GOOD, GOOD, GOOD, AGAIN, AGAIN, GOOD, GOOD, GOOD, GOOD, GOOD];
  let card = {};
  let now = START;
  const ivlHistory = [];
  for (const rating of ratings) {
    card = scheduler.review(card, rating, now);
    ivlHistory.push(Math.floor((card.due - card.last) / DAY));
    now = card.due;
  }
  assert.deepEqual(ivlHistory, [0, 2, 11, 46, 163, 498, 0, 0, 2, 4, 7, 12, 21]);
});

test('py-fsrs test_memo_state: stability and difficulty after Again, Good×5', () => {
  const scheduler = createScheduler();
  const ratings = [AGAIN, GOOD, GOOD, GOOD, GOOD, GOOD];
  const ivlHistory = [0, 0, 1, 3, 8, 21];
  let card = {};
  let now = START;
  ratings.forEach((rating, i) => {
    now += ivlHistory[i] * DAY;
    card = scheduler.review(card, rating, now);
  });
  assert.ok(Math.abs(card.stability - 53.62691) < 1e-4, `stability ${card.stability}`);
  assert.ok(Math.abs(card.difficulty - 6.3574867) < 1e-4, `difficulty ${card.difficulty}`);
});

test('py-fsrs test_repeated_correct_reviews: ten Easy answers bring difficulty down to 1', () => {
  const scheduler = createScheduler();
  let card = {};
  for (let i = 0; i < 10; i++) card = scheduler.review(card, EASY, START + i / 1000);
  assert.equal(card.difficulty, 1);
});

test('FSRS-6: a same-day Good review never lowers stability, a same-day Hard one can', () => {
  const scheduler = createScheduler({ learningSteps: [] });
  const t0 = Date.UTC(2026, 0, 1);
  const first = scheduler.review({}, GOOD, t0);
  assert.ok(scheduler.review(first, GOOD, t0 + 60000).stability >= first.stability);
  assert.ok(scheduler.review(first, HARD, t0 + 60000).stability < first.stability);
});

test('new cards go through the learning steps (1 min, 10 min) before getting days', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const s = createScheduler();
  assert.equal(s.review({}, AGAIN, t0).due - t0, 60000);
  assert.equal(s.review({}, HARD, t0).due - t0, 5.5 * 60000);
  const good = s.review({}, GOOD, t0);
  assert.equal(good.due - t0, 10 * 60000);
  assert.equal(good.state, 'learning');
  const easy = s.review({}, EASY, t0);
  assert.equal(easy.state, 'review');
  assert.equal(easy.due - t0, 8 * DAY); // round(w3 = 8.2956)
});

test('UI grades map to FSRS ratings, and cards saved by older versions keep their progress', () => {
  const t0 = Date.UTC(2026, 0, 1);
  assert.deepEqual(GRADES, { again: 1, hard: 3, good: 4, easy: 5 });
  assert.equal(schedule({}, GRADES.good, t0).state, 'learning');
  // SM-2 era card (interval only) and FSRS-5 era card (stability/difficulty/last) resume as review cards.
  const sm2 = schedule({ reps: 3, interval: 15, due: t0 }, GRADES.good, t0);
  assert.equal(sm2.state, 'review');
  assert.ok((sm2.due - t0) / DAY > 15, 'interval keeps growing from 15 days');
  const fsrs5 = schedule({ reps: 2, stability: 6.1, difficulty: 5, interval: 6, last: t0 - 6 * DAY, due: t0 }, GRADES.good, t0);
  assert.equal(fsrs5.state, 'review');
  assert.ok((fsrs5.due - t0) / DAY > 6);
});

test('isDue is true for unseen cards and cards whose due time has passed', () => {
  const t0 = Date.UTC(2026, 0, 1);
  assert.equal(isDue({}, t0), true);
  assert.equal(isDue({ due: t0 + DAY }, t0), false);
  assert.equal(isDue({ due: t0 - 1 }, t0), true);
});
