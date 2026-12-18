// Knowledge about the Stremio web players (web.stremio.com and the v4 shell at app.strem.io).
// Plain functions; the build strips `export` so this can be concatenated into the content script.

const CONTENT_TYPES = ['movie', 'series', 'channel', 'tv', 'other'];

/**
 * Player routes:
 *   Stremio Web (v5):        #/player/:stream/:streamTransportUrl/:metaTransportUrl/:type/:id/:videoId
 *   v4 shell (app.strem.io): #/player/:type/:id/:videoId/:streamSerialized
 * @returns {{type: string, id: string, videoId: string} | null}
 */
export function parsePlayerHash(hash) {
  const path = String(hash || '').replace(/^#/, '').split('?')[0];
  const parts = path.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts[0] !== 'player') return null;
  let type, id, videoId;
  if (CONTENT_TYPES.includes(parts[1]) && parts.length >= 4) [, type, id, videoId] = parts;
  else if (parts.length >= 6) [type, id, videoId] = parts.slice(4, 7);
  if (!type || !id) return null;
  return { type, id, videoId: videoId || id };
}
