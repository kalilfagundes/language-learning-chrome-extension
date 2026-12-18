// Small in-memory caches so a movie's subtitles are only translated once.

export function lru(max) {
  const map = new Map();
  return {
    get(k) {
      if (!map.has(k)) return undefined;
      const v = map.get(k);
      map.delete(k);
      map.set(k, v);
      return v;
    },
    set(k, v) {
      map.delete(k);
      map.set(k, v);
      if (map.size > max) map.delete(map.keys().next().value);
    },
  };
}

/** Wrap a batch translator with a per-line cache; only uncached lines hit the network. */
export function cachedTranslator(translate, max = 200000) {
  const cache = lru(max);
  return async function cached(texts, from, to) {
    const key = (t) => `${from}|${to}|${t}`;
    const missing = [...new Set(texts.filter((t) => t && cache.get(key(t)) === undefined))];
    if (missing.length) {
      const result = await translate(missing, from, to);
      missing.forEach((t, i) => cache.set(key(t), result[i] ?? ''));
    }
    return texts.map((t) => (t ? cache.get(key(t)) ?? '' : ''));
  };
}

/** Memoize an async fetcher by URL (in-flight requests are shared too). */
export function cachedFetcher(fetcher, max = 300) {
  const cache = lru(max);
  return (url) => {
    let p = cache.get(url);
    if (!p) {
      p = fetcher(url).catch((err) => {
        cache.set(url, undefined);
        throw err;
      });
      cache.set(url, p);
    }
    return p;
  };
}
