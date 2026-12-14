# Contributing

## Get started

Install **mise**, then install the tools and start Firefox with the extension:

```sh
mise trust
mise install
mise run dev
```

`mise run dev` starts a temporary Firefox profile with the extension loaded and reloads it on
every change under `extension/`. Tasks install the locked packages with pnpm when the lockfile
changed.

## Layout

- `extension/`: everything the browser loads, and nothing else. `webExt.sourceDir` in
  `package.json` points `web-ext` at it, so tests and tooling stay out of the package.
- `src/`: the WXT project in TypeScript. `wxt.config.ts` configures it.
- `test/`: tests for the modules under `extension/` and `scripts/`, run by node's own test runner.
  `*.test.ts` files test `src/` and run in Vitest.
- `browsers/`: a JSON merge patch per browser other than Firefox, applied to
  `extension/manifest.json`.
- `scripts/`: `dist.mjs` writes `dist/chrome/` and `dist/safari/` from `extension/` and
  `browsers/`. `mise run dist` runs it. `icons.mjs` renders the PNG icons in
  `extension/icons/light/` and `extension/icons/dark/` with resvg. `mise run icons` runs it.

## Checks

```sh
mise run check
```

It runs gitleaks over the history, the license marker check, `tsc`, the tests and `web-ext lint`.
`web-ext lint` checks Firefox's manifest; the tests check the Chrome and Safari manifests.
`mise run test` runs the tests alone. `mise run build` packs the Firefox extension into
`web-ext-artifacts/`.

## Commits

Use Conventional Commits: `type(scope): short description`.
