// User config travels inside the addon URL (Stremio's convention for configurable addons):
//   https://host/<base64url(JSON)>/manifest.json

export const DEFAULT_CONFIG = {
  learn: 'eng', // ISO 639-2 code of the language being learned (OpenSubtitles convention)
  native: 'por', // ISO 639-2 code of the learner's language
  user: '', // random id that keys the vocabulary book
  streams: [], // base URLs of stream addons whose direct links feed the Learning Player
  translationFirst: false,
};

export function encodeConfig(cfg) {
  return Buffer.from(JSON.stringify(cfg), 'utf8').toString('base64url');
}

export function decodeConfig(segment) {
  try {
    const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const cfg = { ...DEFAULT_CONFIG, ...parsed };
    cfg.user = String(cfg.user || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    cfg.streams = Array.isArray(cfg.streams) ? cfg.streams.filter((s) => /^https?:\/\//.test(s)).map(stripManifest) : [];
    return cfg;
  } catch {
    return null;
  }
}

function stripManifest(url) {
  return url.replace(/\/manifest\.json$/, '').replace(/\/$/, '');
}
