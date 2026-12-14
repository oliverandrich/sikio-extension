# Sikio extension

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup and checks.

## Workflow

- Implement only the requested work.
- Use TDD for behavior changes: a focused test, its intended failure, the smallest passing
  change. Reproduce bugs with a regression test first.
- Run `mise run check` after changes and report its result.
- Commit or push only when explicitly requested.

## Work tracking

Beans tracks work locally. `.beans/` and `.beans.yml` stay ignored. Keep bean ids out of code,
tests and docs.

## Architecture

- The port to WXT is in progress. `src/` holds the WXT project in TypeScript, tested by Vitest.
  The logic modules live in `src/utils/`. `extension/` keeps the entrypoints until they move to
  `src/entrypoints/`, and does not load until then.
- Plain ES modules without a build step. Firefox loads `extension/` as it is.
- `extension/manifest.json` is Firefox's manifest. `browsers/<browser>.json` is a JSON merge
  patch (RFC 7396) for Chrome and Safari. `mise run dist` writes `dist/<browser>/` from both.
- Chrome and Safari show only PNG icons. `mise run icons` renders a light and a dark set from the
  SVGs. Rerun it after changing an SVG and commit the PNGs. The content script reports the colour
  scheme, and the background picks the set.
- Logic lives in `src/utils/` without browser APIs, so Vitest covers it. Browser glue stays
  thin and passes `browser.*` or `fetch` in.
- No runtime dependency. pnpm installs the development packages: `wxt`, `typescript`, `vitest`
  and `web-ext`.
- Sikio's [API v1](https://github.com/oliverandrich/sikio/blob/main/docs/api.md) is the contract.
  The extension learns about a page only from the page itself. It sends a page URL to Sikio only
  for a page it detected as a source or item. Once connected, it fetches a linked feed without
  cookies to tell a podcast from a news feed. A feed on another host needs https and a host
  name that is no local or private address literal. Only feeds with something to play and
  YouTube channel ids go to `subscriptions/match`. News and blog feeds never go to Sikio.
  The prefetch option, off by default, sends `lookup` for every page with a source or item.
  The answer is kept per tab in `storage.session` for the popup.
- The token lives in `storage.local` and goes to the configured instance only.
- The manifest declares `browsingActivity` under `data_collection_permissions`, since page URLs
  go to Sikio. Firefox reads that key from 140 on desktop and 142 on Android, so these are the
  minimum versions.
