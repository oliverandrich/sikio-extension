# Sikio for the browser

A browser extension for [Sikio](https://github.com/oliverandrich/sikio). It shows whether the
open page offers a podcast, channel, episode or video and whether Sikio already has it. It
subscribes to the source or adds the item to the inbox or the queue.

It is built for Safari, Firefox and Chrome.

## Status

Under development. Nothing is published yet.

## Build from source

The build needs [mise](https://mise.jdx.dev/), which installs the pinned Node.js and pnpm:

```sh
mise trust
mise install
mise run build
```

`dist/safari-mv3/`, `dist/firefox-mv3/` and `dist/chrome-mv3/` then hold the
extension for each browser. `mise run build:app` builds the Safari app; it needs Xcode.

## Links

- [CONTRIBUTING.md](CONTRIBUTING.md): development setup and checks.
- [Sikio's extension API](https://github.com/oliverandrich/sikio/blob/main/docs/api.md).

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE).
