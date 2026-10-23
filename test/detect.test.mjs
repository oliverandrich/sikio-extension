// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { detect, state } from "../extension/detect.mjs";

const rss = (href) => ({ rel: "alternate", type: "application/rss+xml", href });
const CHANNEL = "UCabcdefghijklmnopqrstuv";
const channelFeed = (host = "www.youtube.com") =>
  `https://${host}/feeds/videos.xml?channel_id=${CHANNEL}`;

describe("detect", () => {
  test("a page's RSS and Atom links are feed sources, resolved against the page", () => {
    const links = [
      rss("/feed/mp3/"),
      { rel: "alternate", type: "application/atom+xml", href: "https://example.org/atom" },
      { rel: "stylesheet", type: "text/css", href: "/style.css" },
      { rel: "alternate", type: "text/html", href: "/en/" },
    ];

    assert.deepEqual(detect("https://example.org/2026/episode/", links), {
      sources: [
        { kind: "feed", feedUrl: "https://example.org/feed/mp3/" },
        { kind: "feed", feedUrl: "https://example.org/atom" },
      ],
      item: null,
    });
  });

  // HTML rel is a list of tokens, and a MIME type may carry parameters.
  test("rel and type compare without case, as tokens and without parameters", () => {
    for (const link of [
      { rel: " Alternate", type: "Application/RSS+XML", href: "/feed" },
      { rel: "alternate feed", type: "application/rss+xml; charset=utf-8", href: "/feed" },
    ]) {
      assert.deepEqual(detect("https://example.org/", [link]).sources, [
        { kind: "feed", feedUrl: "https://example.org/feed" },
      ]);
    }
  });

  test("a page that is no web page, or no address at all, offers nothing", () => {
    for (const url of [
      "file:///w/9c9de5e8-0a1e-484a-b099-e80766180a6d",
      "moz-extension://abc/w/9c9de5e8-0a1e-484a-b099-e80766180a6d",
      "about:blank",
      undefined,
      "not a url",
    ]) {
      assert.deepEqual(detect(url, [rss("https://example.org/feed")]), { sources: [], item: null });
    }
  });

  test("two links to one feed give one source", () => {
    const links = [rss("/feed"), rss("https://example.org/feed")];

    assert.deepEqual(detect("https://example.org/", links).sources, [
      { kind: "feed", feedUrl: "https://example.org/feed" },
    ]);
  });

  // PeerTube video pages advertise the video's comments as a feed.
  test("comment feeds are no source", () => {
    const links = [rss("https://video.example.org/feeds/video-comments.xml?videoId=1")];
    assert.deepEqual(detect("https://video.example.org/w/abc", links).sources, []);
  });

  test("a link that is no web address is no source", () => {
    const links = [rss("javascript:alert(1)"), rss("ftp://example.org/feed"), rss("")];
    assert.deepEqual(detect("https://example.org/", links).sources, []);
  });

  test("a YouTube channel feed carries the channel id", () => {
    assert.deepEqual(detect("https://www.youtube.com/@someone", [rss(channelFeed())]).sources, [
      { kind: "youtube", feedUrl: channelFeed(), channelId: CHANNEL },
    ]);
  });

  // A mobile channel page links its feed on m.youtube.com.
  test("one channel seen on two YouTube hosts is one source", () => {
    const page = `https://m.youtube.com/channel/${CHANNEL}`;
    assert.equal(detect(page, [rss(channelFeed("m.youtube.com"))]).sources.length, 1);
  });

  test("a YouTube channel URL is a source without a feed link", () => {
    assert.deepEqual(detect(`https://www.youtube.com/channel/${CHANNEL}/videos`, []).sources, [
      { kind: "youtube", feedUrl: channelFeed(), channelId: CHANNEL },
    ]);
  });

  test("YouTube video addresses are items", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=abcdefghijk&t=10",
      "https://m.youtube.com/watch?v=abcdefghijk",
      "https://youtu.be/abcdefghijk",
      "https://www.youtube.com/shorts/abcdefghijk",
      "https://www.youtube.com/live/abcdefghijk",
    ]) {
      assert.deepEqual(detect(url, []).item, { kind: "youtube", url }, url);
    }
  });

  test("other YouTube pages are no item", () => {
    for (const url of [
      "https://www.youtube.com/",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/results?search_query=x",
      "https://notyoutube.com/watch?v=abcdefghijk",
    ]) {
      assert.equal(detect(url, []).item, null, url);
    }
  });

  // PeerTube runs on any host, so only its id formats mark a video.
  test("PeerTube video addresses are items", () => {
    for (const url of [
      "https://video.example.org/w/9c9de5e8-0a1e-484a-b099-e80766180a6d",
      "https://video.example.org/w/kkGMgK9ZtnKfYAgnEtQxbv",
      "https://video.example.org/videos/watch/9c9de5e8-0a1e-484a-b099-e80766180a6d",
      "https://video.example.org/w/9C9DE5E8-0A1E-484A-B099-E80766180A6D",
    ]) {
      assert.deepEqual(detect(url, []).item, { kind: "peertube", url }, url);
    }

    assert.equal(detect("https://blog.example.org/w/about", []).item, null);
  });

  test("Apple Podcasts episode links are items, show links are sources", () => {
    const show = "https://podcasts.apple.com/de/podcast/audiodump/id1208277374";

    assert.deepEqual(detect(`${show}?i=1000732457061`, []), {
      sources: [],
      item: { kind: "podcast", url: `${show}?i=1000732457061` },
    });

    assert.deepEqual(detect(show, []), {
      sources: [{ kind: "apple", pageUrl: show }],
      item: null,
    });

    assert.equal(detect(`${show}/?i=1000732457061`, []).item.kind, "podcast");
    assert.equal(detect(`${show}/`, []).sources[0].kind, "apple");
  });

  test("a page without links or patterns offers nothing", () => {
    assert.deepEqual(detect("https://example.org/", []), { sources: [], item: null });
  });
});

describe("state", () => {
  const subscriptions = [
    { feed_url: "https://example.org/feed/mp3/", channel_id: null },
    { feed_url: channelFeed(), channel_id: CHANNEL },
  ];

  test("a page without sources or item is none", () => {
    assert.equal(state({ sources: [], item: null }, subscriptions), "none");
  });

  test("a source with a subscribed feed URL is subscribed", () => {
    const detected = detect("https://example.org/ep/", [rss("/feed/mp3/")]);
    assert.equal(state(detected, subscriptions), "subscribed");
  });

  // A channel page may link its feed on another YouTube host than the one Sikio stored.
  test("a source with a subscribed channel id is subscribed", () => {
    const detected = detect("https://youtube.com/@someone", [rss(channelFeed("youtube.com"))]);
    assert.equal(state(detected, subscriptions), "subscribed");
  });

  // Sikio may store the https form or the form without a trailing slash of a linked feed.
  test("a feed URL matches without regard to scheme, host case or trailing slash", () => {
    const detected = detect("https://example.org/ep/", [rss("http://EXAMPLE.org/feed/mp3")]);
    assert.equal(state(detected, subscriptions), "subscribed");
  });

  test("any other source or an item is available", () => {
    const other = detect("https://other.example.org/", [rss("/rss")]);
    assert.equal(state(other, subscriptions), "available");
    assert.equal(state(detect("https://youtu.be/abcdefghijk", []), subscriptions), "available");
  });

  // An item's place is known only from Sikio's lookup. A subscribed source shows on an item
  // page too.
  test("a subscribed source wins over an item", () => {
    const { sources } = detect("https://example.org/ep/", [rss("/feed/mp3/")]);
    const item = { kind: "podcast", url: "https://example.org/ep/" };
    assert.equal(state({ sources, item }, subscriptions), "subscribed");
  });
});
