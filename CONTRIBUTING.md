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

## Layout

- `src/`: the WXT project in TypeScript. `wxt.config.ts` configures it.
- `src/entrypoints/`: background, content script, popup and options page.
- `src/utils/`: the modules the entrypoints use.
- `src/assets/`: the stylesheet the popup and the options page import.
- `public/`: files WXT copies as they are, such as the icons and the texts in `_locales/`.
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
