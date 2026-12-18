// Offscreen document: records the Stremio tab's sound (chrome.tabCapture) into a 60 s ring keyed by wall-clock time,
// so saved lines get their original audio even when the video is a cross-origin stream the page may not read.
import { createAudioRing, resample, encodeWav } from './lib/audio-clip.js';

let capture = null; // { tabId, stream, ctx, ring }

function stop() {
  if (!capture) return;
  capture.stream.getTracks().forEach((t) => t.stop());
  capture.ctx.close().catch(() => {});
  capture = null;
}

async function start(streamId, tabId) {
  stop();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
    video: false,
  });
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  source.connect(ctx.destination); // capturing a tab silences it: play the sound back unchanged
  const ring = createAudioRing({ sampleRate: ctx.sampleRate, seconds: 60 });
  const processor = ctx.createScriptProcessor(4096, 2, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  let clock = 0; // wall-clock end of the last block, kept smooth against callback jitter
  processor.onaudioprocess = (e) => {
    const input = e.inputBuffer;
    const mono = new Float32Array(input.length);
    for (let c = 0; c < input.numberOfChannels; c++) {
      const data = input.getChannelData(c);
      for (let i = 0; i < data.length; i++) mono[i] += data[i] / input.numberOfChannels;
    }
    const now = Date.now() / 1000;
    clock = Math.abs(clock + input.length / ctx.sampleRate - now) > 0.3 ? now : clock + input.length / ctx.sampleRate;
    ring.push(mono, clock);
  };
  source.connect(processor);
  processor.connect(mute);
  mute.connect(ctx.destination);
  stream.getAudioTracks()[0]?.addEventListener('ended', stop);
  capture = { tabId, stream, ctx, ring };
}

/** { clip } with base64 WAV, or { why } explaining what went wrong. */
function clip(tabId, segments) {
  if (!capture) return { why: 'the tab is not being recorded (open the popup and press Record, or Alt+Shift+A)' };
  if (capture.tabId !== tabId) return { why: 'another tab is being recorded (press Record again on this one)' };
  // A line paused in the middle comes in pieces: join them.
  const parts = segments.map(([a, b]) => capture.ring.extract(a, b));
  const from = segments[0][0];
  const to = segments[segments.length - 1][1];
  let samples = null;
  if (parts.every(Boolean)) {
    samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const p of parts) {
      samples.set(p, offset);
      offset += p.length;
    }
  }
  if (!samples) {
    const span = capture.ring.span();
    if (!span) return { why: `the recording is empty (audio context ${capture.ctx.state})` };
    if (from < span.start - 0.25 || to > span.end + 0.25) return { why: `the line is not in the recording (it holds ${(span.end - span.start).toFixed(0)} s, line was ${(span.end - from).toFixed(1)} s ago)` };
    return { why: 'the recording of that line is silent' };
  }
  const wav = encodeWav(resample(samples, capture.ring.sampleRate, 16000), 16000);
  let binary = '';
  for (let i = 0; i < wav.length; i += 0x8000) binary += String.fromCharCode(...wav.subarray(i, i + 0x8000));
  return { clip: btoa(binary) };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.target !== 'offscreen') return false;
  Promise.resolve()
    .then(() => {
      if (msg.type === 'offscreen-start') return start(msg.streamId, msg.tabId).then(() => true);
      if (msg.type === 'offscreen-clip') return clip(msg.tabId, msg.segments);
      if (msg.type === 'offscreen-status') return { tabId: capture?.tabId ?? null };
      if (msg.type === 'offscreen-stop') return stop();
      return null;
    })
    .then((data) => reply({ ok: true, data }), (err) => reply({ ok: false, error: String(err?.message || err) }));
  return true;
});
