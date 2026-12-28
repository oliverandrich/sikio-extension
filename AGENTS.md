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

- WXT builds the extension from `src/` for Safari, Firefox and Chrome, all as MV3. `src/entrypoints/`
  holds what the browser loads. `src/manifest.ts` adds the manifest keys WXT does not derive.
- Modules import what they use from `#imports`; auto-imports are off.
- Chrome gets access to all websites at install through `host_permissions`. The content script's
  matches alone give the background no tab address there. Firefox and Safari ask for Sikio's
  address when connecting.
- The background may ask a page before its content script listens, as Firefox does with small
  pages. It then waits briefly for the script's `ready` and asks again, before any request to Sikio.
- Code tells the browsers apart by `import.meta.env.BROWSER`. Vitest passes `FIREFOX` as a
  string, so `!import.meta.env.FIREFOX` is always false there.
- Firefox shows SVG icons, which follow the colour scheme. Safari and Chrome get PNG icons.
  `mise run icons` renders a light and a dark set from the SVGs into `public/icons/`. Rerun it
  after changing an SVG and commit the PNGs. The content script reports the colour scheme, and
  the background picks the set.
- Texts live in `public/_locales/`, in English and German. `t()` from `src/utils/i18n.ts` returns
  one; HTML names it in `data-i18n`. Add each text to both catalogues, with Sikio's German terms.
- `src/utils/settings.ts` defines the values in `storage.local` as WXT storage items.
- The background connects to Sikio, not the options page. Safari on iOS suspends that page during
  the sign-in. After a switch to another app it also clears `storage.session` and numbers the tabs
  anew. The sign-in is therefore in `storage.local`, and its random `state` identifies it. `inTurn()` runs the steps of
  a sign-in one after another.
- `safari/` is the app that carries the extension into Safari, one target each for app and
  extension on both macOS and iOS. Its project lists the files of `dist/safari-mv3/` by name;
  `mise run build:app` fails if one is missing. `MARKETING_VERSION` follows `package.json`.
- Logic lives in `src/utils/`. Modules take `browser.*` areas or `fetch` as arguments where tests
  pass fakes. `src/utils/background.ts` uses `browser` directly; its tests run on WXT's
  `fakeBrowser`.
- No runtime dependency. pnpm installs the development packages: `wxt`, `typescript`, `vitest`
  and `web-ext`.
- Sikio's [API v1](https://github.com/oliverandrich/sikio/blob/main/docs/api.md) is the contract.
  The extension learns about a page only from the page itself. It sends a page URL to Sikio only
  for a page it detected as a source or item. Once connected, it fetches a linked feed without
  cookies to tell a podcast from a news feed. A feed on another host needs https and a host
  name that is no local or private address literal. Only feeds with something to play and
  YouTube channel ids go to `subscriptions/match`. News and blog feeds never go to Sikio.
  On YouTube, the content script reads a channel's page for its feed after an in-page navigation,
  since the document keeps the feed link of the channel it was loaded for.
  The prefetch option, off by default, sends `lookup` for every page with a source or item.
  The answer is kept per tab in `storage.session` for the popup.
  media.ccc.de swaps its pages through Turbolinks. The content script reports each swap, and the
  background then reads the page's links again.
- The token lives in `storage.local` and goes to the configured instance only.
- The manifest declares `browsingActivity` under `data_collection_permissions`, since page URLs
  go to Sikio. Firefox reads that key from 140 on desktop and 142 on Android, so these are the
  minimum versions.
