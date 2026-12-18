// Human title for what is playing, from Stremio's Cinemeta metadata
// (https://v3-cinemeta.strem.io/meta/<type>/<imdb id>.json): "Film (1994)" or "Series · S01E02 · Episode".

const pad = (n) => String(n).padStart(2, '0');

/**
 * @param {object|null} meta  Cinemeta `meta` object
 * @param {string} videoId    "tt0111161" for a film, "tt0903747:1:2" for an episode
 * @returns {string|null}
 */
export function formatMediaTitle(meta, videoId) {
  if (!meta?.name) return null;
  const [, season, episode] = String(videoId || '').split(':');
  if (season === undefined || episode === undefined) {
    const year = meta.year || String(meta.releaseInfo || '').match(/\d{4}/)?.[0];
    return year ? `${meta.name} (${year})` : meta.name;
  }
  const video = (meta.videos || []).find((v) => v.id === videoId) || (meta.videos || []).find((v) => String(v.season) === season && String(v.episode) === episode);
  const label = `S${pad(season)}E${pad(episode)}`;
  const episodeName = video?.name || video?.title || '';
  const placeholder = /^episode\s*\d+$/i.test(episodeName.trim());
  return [meta.name, label, !placeholder && episodeName ? episodeName : null].filter(Boolean).join(' · ');
}
