# Network Wars

A web version of Jim Rutt's *Network Wars* for phones. It adds alliances to the original game: neighbours who fear the same faction do not attack each other. It has no dependencies and no build step. [RULES.md](RULES.md) lists the rules, their sources and the known differences from the original.

- `src/engine.js`: rules, board generation and bots. It has no DOM access.
- `src/ui.js`: SVG board, animation, input and dialogs.
- `src/store.js`: saves the game and statistics in `localStorage`.
- `sw.js` and `manifest.webmanifest`: home-screen installation and offline play.

```sh
npm start        # serves http://localhost:8080
npm test
npm run stamp    # run after changing any app file, before deploying
```

`npm run stamp` updates the version in `sw.js`. Without it, installed copies keep the old files. `npm test` fails if the stamp is out of date.

## Deploying

`npm run deploy` stamps `sw.js`, runs the tests, and uploads the app to Cloudflare Workers. It needs `wrangler`, logged in with `wrangler login`. `.assetsignore` limits the upload to the app's own files.

Any other static host also works. HTTPS is required: browsers do not run service workers on plain HTTP, except on localhost. All paths are relative, so a subdirectory works.

On iPhone, open the page in Safari and use Share, then Add to Home Screen. On Android, use Install app in the game's menu or the browser's menu.
