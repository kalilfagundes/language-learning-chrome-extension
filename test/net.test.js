import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchRetry } from '../src/net.js';

const opts = (fetchImpl, extra = {}) => ({ fetchImpl, backoffMs: 1, timeoutMs: 50, ...extra });

test('a connection that fails is tried again, and the first answer wins', async () => {
  let calls = 0;
  const res = await fetchRetry('u', {}, opts(async () => {
    calls++;
    if (calls < 3) throw new TypeError('fetch failed');
    return { ok: true, status: 200 };
  }));
  assert.equal(res.status, 200);
  assert.equal(calls, 3);
});

test('a connection that stalls times out and is tried again', async () => {
  let calls = 0;
  const res = await fetchRetry('u', {}, opts((url, { signal }) => {
    calls++;
    if (calls === 1) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    return Promise.resolve({ ok: true, status: 200 });
  }));
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
});

test('HTTP errors are returned at once, not retried', async () => {
  let calls = 0;
  const res = await fetchRetry('u', {}, opts(async () => { calls++; return { ok: false, status: 404 }; }));
  assert.equal(res.status, 404);
  assert.equal(calls, 1);
});

test('after the last attempt the network error is thrown', async () => {
  let calls = 0;
  await assert.rejects(fetchRetry('u', {}, opts(async () => { calls++; throw new TypeError('fetch failed'); }, { attempts: 2 })), /fetch failed/);
  assert.equal(calls, 2);
});

test("the caller's own abort stops the retries", async () => {
  const ctrl = new AbortController();
  let calls = 0;
  await assert.rejects(fetchRetry('u', { signal: ctrl.signal }, opts(async () => { calls++; ctrl.abort(); throw new DOMException('aborted', 'AbortError'); })));
  assert.equal(calls, 1);
});

test('each attempt waits longer than the one before', async () => {
  const waits = [];
  await assert.rejects(fetchRetry('u', {}, opts((url, { signal }) => new Promise((_, reject) => {
    const t0 = Date.now();
    signal.addEventListener('abort', () => { waits.push(Date.now() - t0); reject(signal.reason); });
  }), { attempts: 3, timeoutMs: 40 })));
  assert.equal(waits.length, 3);
  assert.ok(waits[1] > waits[0] && waits[2] > waits[1], waits.join(','));
});

test('the timeout covers the headers only: a slow body after them is not aborted', async () => {
  let seen;
  const res = await fetchRetry('u', {}, opts((url, { signal }) => {
    seen = signal;
    return Promise.resolve({ ok: true, status: 200 });
  }, { timeoutMs: 20 }));
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(res.status, 200);
  assert.equal(seen.aborted, false);
});
