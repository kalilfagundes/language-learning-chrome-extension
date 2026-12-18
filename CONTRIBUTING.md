# Contributing

Thanks for helping. Bug reports, new site adapters, translations of the docs and fixes are all welcome.

## Setup

```bash
npm test                  # must pass before and after your change
npm run build:extension   # then load dist/extension unpacked in chrome://extensions
```

Node.js 22+ is the only requirement. Please don't add npm dependencies: the extension ships its source as is, and the shared logic in `src/` must run both in the browser and in Node.

## Where things go

- **Logic that doesn't touch the DOM** (parsing, scheduling, word states, site detection) goes in `src/`, with a test in `test/`. `extension/build.js` copies it into the extension. If you add a file to `src/` that the extension needs, add it to the `SHARED` list in `build.js`.
- **The overlay** (`extension/overlay/overlay-core.js`) is shared by every video site. Site-specific code belongs in the host scripts (`youtube-host.js`, `sites-host.js`), not in the overlay.
- **A new video site** needs an entry in `src/sites.js`, a track reader in `src/streams.js` (with a fixture-based test), the URL patterns in `extension/manifest.json`, and a run of the parity checks described in the README.

## Tests

- Tests use `node:test` and never touch the network. Fake the service (see `test/helpers/` and the existing tests).
- Name a test after the behaviour it checks, as a sentence: `the caption URL reuses the player request for another language`.

## Pull requests

- Keep one change per pull request, and explain what the learner sees differently.
- For UI changes, include a screenshot or a short recording.
- For a new site, say which parity checks pass and which can't (for example, original audio on DRM sites).

## Reporting bugs

Please include the browser and version, the site and a link to the video (if it's public), the languages you chose, and what the extension's console shows (`chrome://extensions` → the extension → **service worker** → Console).

Never paste your API keys in an issue.
