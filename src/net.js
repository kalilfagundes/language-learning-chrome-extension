// fetch that tries again when the connection itself fails or stalls (no HTTP answer at all).
// Some hosts (subs5.strem.io, behind Cloudflare) sometimes hang while connecting and then answer
// at once on the next try, so a short timeout per attempt plus a retry beats one long wait.
// HTTP errors (404, 429, 500…) are returned as they are: retrying them is the caller's call.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {{attempts?: number, timeoutMs?: number, backoffMs?: number, fetchImpl?: typeof fetch}} [opts]
 * @returns {Promise<Response>}
 */
export async function fetchRetry(url, init = {}, { attempts = 3, timeoutMs = 8000, backoffMs = 400, fetchImpl = fetch } = {}) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    if (init.signal?.aborted) throw init.signal.reason;
    // Each try waits longer: a stalled connection is cut early, a slow but working host still gets time to answer.
    // The timer only covers getting the answer's headers: once they arrive it is cleared, so a big body
    // (the frequency lists are megabytes) is not cut off halfway on a slow connection.
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new DOMException('The operation timed out.', 'TimeoutError')), timeoutMs * (i + 1));
    const signal = init.signal ? AbortSignal.any([init.signal, timeout.signal]) : timeout.signal;
    try {
      return await fetchImpl(url, { ...init, signal });
    } catch (err) {
      // The caller cancelled: stop. Otherwise it was a network failure or our own timeout: try again.
      if (init.signal?.aborted) throw err;
      lastError = err;
      if (i < attempts - 1) await sleep(backoffMs * (i + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}
