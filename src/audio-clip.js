// Original-audio clips for saved sentences and words.
// The overlay keeps the last few seconds of the video's audio in memory (a ring of PCM blocks tagged with the
// video time at which each block ends); when the learner saves a line, the samples of that line are cut out,
// resampled to 16 kHz and stored as a small mono WAV. Plain functions: concatenated into the content script.

const TOLERANCE = 0.25; // seconds of slack at the edges of a line
const SILENCE_RMS = 1e-4; // browsers zero out audio they will not let a page capture

/**
 * @param {{sampleRate: number, seconds?: number}} opts
 */
export function createAudioRing({ sampleRate, seconds = 45 }) {
  let blocks = []; // { samples: Float32Array, start: s, end: s } in video time
  let total = 0;

  return {
    sampleRate,
    /** @param {Float32Array} samples mono samples  @param {number} endTime video time (s) at the end of the block */
    push(samples, endTime) {
      const start = endTime - samples.length / sampleRate;
      const last = blocks[blocks.length - 1];
      // A seek (backwards, or a jump forward) starts over, so a clip never mixes two places of the film.
      if (last && (endTime < last.end - 0.01 || start > last.end + 1)) {
        blocks = [];
        total = 0;
      }
      blocks.push({ samples: Float32Array.from(samples), start, end: endTime });
      total += samples.length;
      while (total > seconds * sampleRate && blocks.length > 1) total -= blocks.shift().samples.length;
    },
    /** Samples between two video times, or null when they are not (all) in the ring or are silent. */
    extract(from, to) {
      if (!blocks.length || from < blocks[0].start - TOLERANCE || to > blocks[blocks.length - 1].end + TOLERANCE) return null;
      const parts = [];
      for (const b of blocks) {
        if (b.end <= from || b.start >= to) continue;
        const i0 = Math.max(0, Math.round((from - b.start) * sampleRate));
        const i1 = Math.min(b.samples.length, Math.round((to - b.start) * sampleRate));
        if (i1 > i0) parts.push(b.samples.subarray(i0, i1));
      }
      const length = parts.reduce((n, p) => n + p.length, 0);
      if (!length) return null;
      const out = new Float32Array(length);
      let offset = 0;
      for (const p of parts) {
        out.set(p, offset);
        offset += p.length;
      }
      let energy = 0;
      for (let i = 0; i < out.length; i++) energy += out[i] * out[i];
      return Math.sqrt(energy / out.length) < SILENCE_RMS ? null : out;
    },
    clear() {
      blocks = [];
      total = 0;
    },
    /** What the ring holds, for diagnostics: {start, end} in its time base, or null when empty. */
    span() {
      return blocks.length ? { start: blocks[0].start, end: blocks[blocks.length - 1].end } : null;
    },
  };
}

/** Linear-interpolation resampling. */
export function resample(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const length = Math.round((samples.length * toRate) / fromRate);
  const out = new Float32Array(length);
  const ratio = fromRate / toRate;
  for (let i = 0; i < length; i++) {
    const x = i * ratio;
    const i0 = Math.floor(x);
    const i1 = Math.min(i0 + 1, samples.length - 1);
    out[i] = samples[i0] + (samples[i1] - samples[i0]) * (x - i0);
  }
  return out;
}

/** Mono 16-bit PCM WAV file bytes. */
export function encodeWav(samples, sampleRate) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset, text) => [...text].forEach((c, i) => (bytes[offset + i] = c.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true);
  }
  return bytes;
}

/**
 * When the page may not read the video's samples (cross-origin streams), the extension records the whole tab
 * instead, by wall-clock time. This log remembers when each moment of the film was playing, so a subtitle line
 * (video time) can be found in that recording. Stretches end at pauses, seeks and speed jumps.
 */
export function createPlayLog({ keepSeconds = 120 } = {}) {
  let samples = []; // { w: wall s, v: video s, playing }
  const continuous = (a, b) => {
    if (!a.playing || !b.playing) return false;
    const dw = b.w - a.w;
    const dv = b.v - a.v;
    return dw > 0 && dw <= 3 && dv > 0 && dv / dw >= 0.2 && dv / dw <= 4.5;
  };
  /** Runs of continuously playing samples, newest first. */
  function stretches() {
    const out = [];
    let run = [];
    for (let i = 0; i < samples.length; i++) {
      if (run.length && continuous(run[run.length - 1], samples[i])) run.push(samples[i]);
      else {
        if (run.length > 1) out.push(run);
        run = samples[i].playing ? [samples[i]] : [];
      }
    }
    if (run.length > 1) out.push(run);
    return out.reverse();
  }
  const interp = (run, t) => {
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i];
      const b = run[i + 1];
      if (t >= a.v && t <= b.v) return a.w + ((t - a.v) * (b.w - a.w)) / (b.v - a.v);
    }
    return null;
  };
  return {
    record(wall, videoTime, playing) {
      samples.push({ w: wall, v: videoTime, playing: Boolean(playing) });
      while (samples.length > 2 && samples[0].w < wall - keepSeconds) samples.shift();
    },
    /** Wall time at which a video time was playing (latest playthrough), or null. */
    toWall(t) {
      for (const run of stretches()) {
        const w = interp(run, t);
        if (w !== null) return w;
      }
      return null;
    },
    /** Wall-clock range of a video-time range played in one go, or null. Edges may overshoot by 0.5 s. */
    range(from, to) {
      const SLACK = 0.5;
      for (const run of stretches()) {
        const first = run[0].v;
        const last = run[run.length - 1].v;
        if (from < first - SLACK || to > last + SLACK || from > last || to < first) continue;
        return [interp(run, Math.max(from, first)), interp(run, Math.min(to, last))];
      }
      return null;
    },
    /**
     * Wall-clock pieces that together play a video-time range, oldest first: one piece normally, more when the
     * line was paused in the middle (the latest playthrough wins). Null when part of it was never played.
     */
    segments(from, to) {
      const SLACK = 0.5;
      const pieces = [];
      let cursor = to; // video time still to be covered, going backwards
      for (const run of stretches()) {
        const first = run[0].v;
        const last = run[run.length - 1].v;
        if (last < cursor - SLACK || first >= cursor) continue; // does not reach the part still missing
        const a = Math.max(from, first);
        const b = Math.min(cursor, last);
        if (b > a) pieces.unshift([interp(run, a), interp(run, b)]);
        cursor = a;
        if (cursor <= from + SLACK) return pieces.length ? pieces : null;
      }
      return null;
    },
    clear() {
      samples = [];
    },
  };
}
