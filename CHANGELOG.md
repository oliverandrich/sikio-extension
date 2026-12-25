# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- The popup, the options page and the toolbar titles are in German or English, following the
  browser's language.
- The extension builds for Safari as well, from version 18. Sikio lists it as Safari.
- An app for macOS and iOS carries the extension into Safari. It says whether the extension is on
  and opens the setting for it.
- The options page connects the extension to a Sikio instance. The account confirms in Sikio,
  and no token is copied by hand. The sign-in opens in an ordinary tab, which closes once the
  extension has its token. This needs a Sikio that accepts `/extension/connected` as redirect
  URI.
- The toolbar button shows its logo in colour where a page offers a podcast, channel, episode
  or video to add. A check marks what you subscribe to or have in your library. It is greyed
  out where a page offers nothing. Each page load sends the page's feed URLs to Sikio's match
  endpoint, so a subscription changed in Sikio shows at once.
- In Safari and Chrome the toolbar icon follows the browser's light or dark appearance, as it
  does in Firefox.
- Its popup subscribes to the page's sources and adds its episode or video to the inbox or the
  queue. It shows the episode or video as a card with its picture, date and runtime, and the
  sources with theirs. Pictures load through Sikio, so publishers never see the popup.
- The options page shows the connected Sikio, the name it lists this browser under, and the
  lookup in the background as a switch.
- On YouTube, the toolbar button follows a change from one channel to another or to the home page.
  YouTube keeps the first channel's feed link in the page, so the extension reads the feed of a
  channel opened this way from the channel's page on YouTube.
- The extension offers the channels, podcasts and years of DjangoTV and its videos.
- The extension offers the videos of PyVideo that are on YouTube.
- The extension offers the conferences of media.ccc.de and their talks. This needs Sikio 0.17.
- An option on the options page looks up pages in the background, so the popup opens with its
  content. An answer older than five minutes shows at once and is looked up again meanwhile. It is
  off by default, since Sikio then reads every page with a source or item.
