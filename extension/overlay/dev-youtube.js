// Development: the YouTube parts for public/dev-youtube.js. Caption files go to the local server, which builds
// the transcript like the extension background does (POST /api/captions, then the usual transcript route).
function sllSiteEnv(env) {
  return youtubeEnv(env, async (src, mode, raw) => {
    const res = await fetch(`${sllApi}/captions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src, raw }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `captions HTTP ${res.status}`);
    return env.transcript(src, mode);
  });
}
