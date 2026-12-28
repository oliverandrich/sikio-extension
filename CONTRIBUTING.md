# Contributing

## Get started

Install **mise**, then install the tools and start Firefox with the extension:

```sh
mise trust
mise install
mise run dev
```

`mise run dev` starts a temporary Firefox profile with the extension loaded and reloads it on
every change. `mise run dev:chrome` does the same in Chrome. Tasks install the locked packages
with pnpm when the lockfile changed.

WXT cannot start Safari. Run `mise run build:safari`, then choose **Add Temporary Extension…**
under Safari → Settings → Developer and pick `dist/safari-mv3/`. The Developer tab needs
**Show features for web developers** under Advanced.

The Safari app in `safari/` carries the extension to macOS and iOS. It needs Xcode.
`mise run build:app` builds it for macOS and the iOS simulator into `dist/app/`. To run it from
Xcode, run `mise run build:safari` first, since the project takes the extension's files from
`dist/safari-mv3/`. After an update of the app, open pages in a new tab; Safari does not run the
extension in tabs from before.

A device needs a signed app. Pass your team to `xcodebuild` as `DEVELOPMENT_TEAM`. A bundle ID
belongs to one team, so pass your own as `APP_BUNDLE_IDENTIFIER`. The extension's ID follows it.

## Layout

- `src/`: the WXT project in TypeScript. `wxt.config.ts` configures it.
- `src/entrypoints/`: background, content script, popup and options page.
- `src/utils/`: the modules the entrypoints use.
- `src/assets/`: the stylesheet the popup and the options page import.
- `public/`: files WXT copies as they are, such as the icons and the texts in `_locales/`.
- `safari/`: the Xcode project of the Safari app. `App/` is its window in SwiftUI, `Extension/`
  the class Safari requires.
- `store/`: the texts and pictures of the store listings.
- `test/`: Vitest tests for `src/` and `scripts/`.
- `scripts/`: `icons.ts` renders the PNG icons in `public/icons/light/` and
  `public/icons/dark/` with resvg. `mise run icons` runs it.

## Checks

```sh
mise run check
```

It runs gitleaks over the history, the license marker check, `tsc`, the tests and `web-ext lint`
on Firefox's build. The tests check the manifests of all three browsers. `mise run test` runs the
tests alone. `mise run build` builds all three into `dist/`. `mise run zip` packs them
for the stores, with a sources archive for Firefox's review.

## Commits

Use Conventional Commits: `type(scope): short description`.
