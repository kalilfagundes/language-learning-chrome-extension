// Messaging helper for the extension's own pages (popup, Learning Center).
export function call(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (res) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (res?.ok) resolve(res.data);
      else reject(new Error(res?.error || 'request failed'));
    });
  });
}
