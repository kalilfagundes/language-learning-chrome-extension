// YouTube content script entry: the overlay with the extension's data (bridge.js) and the YouTube parts.
startLanguageOverlay(youtubeEnv(extensionEnv(), (src, mode, raw) => sllCall('transcript', { src, mode, raw })));
