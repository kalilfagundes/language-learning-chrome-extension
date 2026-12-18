// Streaming and course sites content script entry: the overlay with the extension's data (bridge.js) and the site parts.
startLanguageOverlay(sitesEnv(extensionEnv(), (src, mode, raw, format) => sllCall('transcript', { src, mode, raw, format })));
