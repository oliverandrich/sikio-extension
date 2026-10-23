# Contributing

## Get started

Install **mise**, then install the tools and start Firefox with the extension:

```sh
mise trust
mise install
mise run dev
```

`mise run dev` starts a temporary Firefox profile with the extension loaded and reloads it on
every change under `extension/`. Tasks install the pinned `web-ext` when the lockfile changed.

## Layout

- `extension/`: everything the browser loads, and nothing else. `webExt.sourceDir` in
  `package.json` points `web-ext` at it, so tests and tooling stay out of the package.
- `test/`: tests for the modules under `extension/`, run by node's own test runner.

## Checks

```sh
mise run check
```

It runs gitleaks over the history, the license marker check, the tests and `web-ext lint`.
`mise run test` runs the tests alone. `mise run build` packs the extension into
`web-ext-artifacts/`.

## Commits

Use Conventional Commits: `type(scope): short description`.
