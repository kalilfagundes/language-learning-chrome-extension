// Bridge from the content scripts (Stremio and YouTube) to the extension's background, which does all the work.
function sllCall(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (res) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (res?.ok) resolve(res.data);
      else reject(new Error(res?.error || 'request failed'));
    });
  });
}

// The popup asks whether the overlay runs on this tab (to offer the original-audio recording) without needing to
// read the tab's address, which Chrome hides on sites outside host_permissions.
if (window === window.top) {
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type === 'sll-ping') reply(true);
  });
}

/** What the overlay needs from the extension, shared by every site. */
function extensionEnv() {
  return {
    settings: () => sllCall('settings'),
    sources: (contentType, id) => sllCall('sources', { contentType, id }),
    mediaTitle: (contentType, id, videoId) => sllCall('mediaTitle', { contentType, id, videoId }),
    transcript: (src, mode) => sllCall('transcript', { src, mode }),
    exportSrt: (src, mode) => sllCall('exportSrt', { src, mode }),
    translate: (q) => sllCall('translate', { q }),
    define: (word) => sllCall('define', { word }),
    grammar: (word, sentence) => sllCall('grammar', { word, sentence }),
    tabClip: (segments) => sllCall('tabClip', { segments }),
    attachAudio: (target, audio) => sllCall('attachAudio', { ...target, audio }),
    onTabAudio: (callback) => chrome.runtime.onMessage.addListener((msg) => msg?.type === 'sll-audio' && callback(msg.recording)),
    episodeWords: (src) => sllCall('episodeWords', { src }),
    vocab: () => sllCall('vocab'),
    wordStates: (list = true) => sllCall('wordStates', { list }),
    markWord: (word, status) => sllCall('markWord', { word, status }),
    missedLine: (words, line, source) => sllCall('missedLine', { words, line, source }),
    // Marks or levels changed (here, in another tab or in the popup).
    onWordStatesChanged: (callback) =>
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && (changes.wordMarks || changes.wordLevels || changes.earGaps)) callback();
      }),
    save: (entry) => sllCall('save', { entry }),
    addContexts: (items) => sllCall('addContexts', { items }),
    saveSentence: (sentence) => sllCall('saveSentence', { sentence }),
    removeSentence: (text) => sllCall('removeSentence', { text }),
    removeWord: (word) => sllCall('remove', { word }),
    sentences: () => sllCall('sentences'),
    saveWatchLater: (item) => sllCall('saveWatchLater', { item }),
    removeWatchLater: (key) => sllCall('removeWatchLater', { key }),
    watchLater: () => sllCall('watchLater'),
    onSavedChanged: (callback) =>
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !(changes.vocab || changes.sentences)) return;
        callback({ vocab: changes.vocab?.newValue, sentences: changes.sentences?.newValue });
      }),
    tts: (text) => sllCall('tts', { text }),
    aiExplain: (word, sentence) => sllCall('aiExplain', { word, sentence }),
    aiGrammar: (sentence) => sllCall('aiGrammar', { sentence }),
    aiSummary: (src) => sllCall('aiSummary', { src }),
    aiAsk: (question, src) => sllCall('aiAsk', { question, src }),
    pronounce: (audio, mime, text) => sllCall('pronounce', { audio, mime, text }),
    openTalk: (src, title) => sllCall('openPage', { page: `talk.html?${new URLSearchParams({ src, title })}` }),
    openLearningCenter: () => sllCall('openLearningCenter'),
    // Settings saved in the popup apply to an open tab without reloading it.
    onSettingsChanged: (callback) =>
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes.settings) sllCall('settings').then(callback, () => {});
      }),
  };
}
