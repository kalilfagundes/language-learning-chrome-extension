// FSRS-6 spaced repetition, ported from the reference implementation py-fsrs
// (https://github.com/open-spaced-repetition/py-fsrs, fsrs/scheduler.py, MIT licence) with its defaults:
// 21 FSRS-6 parameters, 90% desired retention, learning steps 1 min + 10 min, relearning step 10 min,
// maximum interval 36500 days. Interval fuzz is not applied. Pure and dependency-free (the browser imports it too).
//
// Card fields: state ('learning' | 'review' | 'relearning'), step, stability (days), difficulty (1–10),
// last (epoch ms of the last review), due (epoch ms), interval (whole days until due), reps, lapses.

const MINUTE = 60000;
const DAY = 86400000;
const STABILITY_MIN = 0.001;

export const DEFAULT_PARAMETERS = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483,
  0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

/** FSRS ratings. */
export const RATING = { again: 1, hard: 2, good: 3, easy: 4 };
/** Grades used by the UI and stored API (kept from earlier versions): again 1, hard 3, good 4, easy 5. */
export const GRADES = { again: 1, hard: 3, good: 4, easy: 5 };
const gradeToRating = (grade) => (grade >= 5 ? 4 : grade === 4 ? 3 : grade === 3 ? 2 : 1);

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Python's round(): halves go to the even neighbour. */
function roundHalfEven(x) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

export function createScheduler({
  parameters = DEFAULT_PARAMETERS,
  desiredRetention = 0.9,
  learningSteps = [1 * MINUTE, 10 * MINUTE],
  relearningSteps = [10 * MINUTE],
  maximumInterval = 36500,
} = {}) {
  const w = parameters;
  const DECAY = -w[20];
  const FACTOR = 0.9 ** (1 / DECAY) - 1;

  const initialStability = (g) => Math.max(w[g - 1], STABILITY_MIN);
  const rawInitialDifficulty = (g) => w[4] - Math.exp(w[5] * (g - 1)) + 1;
  const initialDifficulty = (g) => clamp(rawInitialDifficulty(g), 1, 10);
  const retrievability = (elapsedDays, s) => (1 + (FACTOR * elapsedDays) / s) ** DECAY;
  const nextIntervalDays = (s) => clamp(roundHalfEven((s / FACTOR) * (desiredRetention ** (1 / DECAY) - 1)), 1, maximumInterval);

  function nextDifficulty(d, g) {
    const damped = d + ((10 - d) * -(w[6] * (g - 3))) / 9; // linear damping
    return clamp(w[7] * rawInitialDifficulty(4) + (1 - w[7]) * damped, 1, 10); // mean reversion to D0(Easy), unclamped
  }

  function recallStability(d, s, r, g) {
    const hard = g === 2 ? w[15] : 1;
    const easy = g === 4 ? w[16] : 1;
    return s * (1 + Math.exp(w[8]) * (11 - d) * s ** -w[9] * (Math.exp((1 - r) * w[10]) - 1) * hard * easy);
  }

  function forgetStability(d, s, r) {
    const longTerm = w[11] * d ** -w[12] * ((s + 1) ** w[13] - 1) * Math.exp((1 - r) * w[14]);
    const shortTerm = s / Math.exp(w[17] * w[18]);
    return Math.min(longTerm, shortTerm);
  }

  function shortTermStability(s, g) {
    let inc = Math.exp(w[17] * (g - 3 + w[18])) * s ** -w[19];
    if (g >= 3) inc = Math.max(inc, 1); // FSRS-6: only Good and Easy may not lower stability; Hard can
    return s * inc;
  }

  /** Update stability and difficulty for a review at `now` (same-day reviews use the short-term formula). */
  function updateMemory(card, g, now) {
    if (card.stability === undefined || card.difficulty === undefined) {
      return { stability: initialStability(g), difficulty: initialDifficulty(g) };
    }
    const elapsedDays = Math.max(0, Math.floor((now - card.last) / DAY));
    const stability =
      elapsedDays < 1
        ? shortTermStability(card.stability, g)
        : g === 1
          ? forgetStability(card.difficulty, card.stability, retrievability(elapsedDays, card.stability))
          : recallStability(card.difficulty, card.stability, retrievability(elapsedDays, card.stability), g);
    return { stability: Math.max(stability, STABILITY_MIN), difficulty: nextDifficulty(card.difficulty, g) };
  }

  /** Learning / relearning steps: returns [state, step, delay in ms]. */
  function stepThrough(steps, step, g, stability, stepState) {
    const toReview = () => ['review', null, nextIntervalDays(stability) * DAY];
    if (steps.length === 0 || (step >= steps.length && g >= 2)) return toReview();
    if (g === 1) return [stepState, 0, steps[0]];
    if (g === 2) {
      if (step === 0 && steps.length === 1) return [stepState, step, steps[0] * 1.5];
      if (step === 0 && steps.length >= 2) return [stepState, step, (steps[0] + steps[1]) / 2];
      return [stepState, step, steps[step]];
    }
    if (g === 3) {
      if (step + 1 === steps.length) return toReview();
      return [stepState, step + 1, steps[step + 1]];
    }
    return toReview(); // Easy
  }

  /** Cards saved by earlier versions of this app (SM-2 or FSRS-5) resume as review cards. */
  function migrate(card) {
    if (card.state || (!card.reps && card.stability === undefined)) return card;
    const interval = card.interval || 1;
    return {
      ...card,
      state: 'review',
      step: null,
      stability: card.stability ?? Math.max(interval, 1),
      difficulty: card.difficulty ?? 5,
      last: card.last ?? (card.due !== undefined ? card.due - interval * DAY : undefined),
    };
  }

  function review(input, rating, now) {
    const card = migrate(input);
    const g = rating;
    const state = card.state || 'learning';
    const memory = updateMemory(card, g, now);
    let next;
    if (state === 'learning') next = stepThrough(learningSteps, card.step ?? 0, g, memory.stability, 'learning');
    else if (state === 'relearning') next = stepThrough(relearningSteps, card.step ?? 0, g, memory.stability, 'relearning');
    else if (g === 1 && relearningSteps.length) next = ['relearning', 0, relearningSteps[0]];
    else next = ['review', null, nextIntervalDays(memory.stability) * DAY];
    const [nextState, step, delay] = next;
    return {
      ...card,
      ...memory,
      state: nextState,
      step,
      reps: (card.reps || 0) + 1,
      lapses: (card.lapses || 0) + (state === 'review' && g === 1 ? 1 : 0),
      last: now,
      due: now + delay,
      interval: Math.floor(delay / DAY),
    };
  }

  return { review, retrievability, nextIntervalDays };
}

const defaultScheduler = createScheduler();

/** Review with the UI grade (again 1, hard 3, good 4, easy 5) and the default FSRS-6 settings. */
export function schedule(card, grade, now) {
  return defaultScheduler.review(card, gradeToRating(Number(grade)), now);
}

export function isDue(card, now) {
  return card.due === undefined || card.due <= now;
}
