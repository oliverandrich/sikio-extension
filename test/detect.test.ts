// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { detect } from "@/utils/detect";

const rss = (href: string) => ({ rel: "alternate", type: "application/rss+xml", href });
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

  // Its items look like a blog's, so the address decides, as in Sikio. The feeds at /feeds/ mix
  // all channels, and Sikio refuses them.
  test("a DjangoTV page's source is its channel's feed", () => {
    const page = "https://djangotv.com/podcasts/djangochat/";
    const links = ["podcasts/djangochat/feed/", "podcasts/djangochat/atom/", "feeds/", "feeds/atom/"];
    const { sources } = detect(page, links.map((path) => rss(`https://djangotv.com/${path}`)));
    assert.deepEqual(sources, [{ kind: "djangotv", feedUrl: `${page}feed/` }]);
  });

  test("a video's page on DjangoTV is an item", () => {
    const url = "https://djangotv.com/videos/djangochat/2026/django-in-space-loes-crama/";
    assert.deepEqual(detect(url, []).item, { kind: "djangotv", url });
  });

  test("other DjangoTV pages are no item", () => {
    for (const path of ["", "videos/", "videos/djangocon-us/2026/", "podcasts/djangochat/"]) {
      assert.equal(detect(`https://djangotv.com/${path}`, []).item, null, path);
    }
    assert.equal(detect("https://example.org/videos/a/2026/b/", []).item, null);
  });

  // Every page of media.ccc.de links feeds of the whole site, and a conference one feed per format.
  const cccLinks = ["podcast.xml", "podcast-archive.xml", "updates.rdf", "news.atom"].map((path) =>
    rss(`https://media.ccc.de/${path}`),
  );
  const cccFeeds = ["", "av1-hq", "mp3", "mp4-hq", "opus", "webm-hq"].map((name) =>
    rss(name && `https://media.ccc.de/c/39c3/podcast/${name}.xml`),
  );
  const cccSource = (acronym: string) => ({
    kind: "ccc",
    feedUrl: `https://media.ccc.de/c/${acronym}/podcast/mp4-hq.xml`,
  });

  test("a conference on media.ccc.de is one source, also before its first talk", () => {
    for (const path of ["c/39c3", "c/39c3/Security", "b/congress/2025"]) {
      const { sources, item } = detect(`https://media.ccc.de/${path}`, [...cccFeeds, ...cccLinks]);
      assert.deepEqual(sources, [cccSource("39c3")], path);
      assert.equal(item, null, path);
    }
    assert.deepEqual(detect("https://media.ccc.de/c/40c3", cccLinks).sources, [cccSource("40c3")]);
  });

  test("a talk's page on media.ccc.de is an item of its conference", () => {
    const url = "https://media.ccc.de/v/39c3-atoms-in-space";
    assert.deepEqual(detect(url, [...cccFeeds, ...cccLinks]), {
      sources: [cccSource("39c3")],
      item: { kind: "ccc", url },
    });
  });

  // The site swaps pages in place, and the address changes before the <link> elements do.
  test("the feeds of the page before do not count on media.ccc.de", () => {
    assert.deepEqual(detect("https://media.ccc.de/", cccFeeds).sources, []);
    const { sources } = detect("https://media.ccc.de/c/38c3", cccFeeds);
    assert.deepEqual(sources, [cccSource("38c3")]);
  });

  // Sikio reads these feeds as podcasts.
  test("another site's link to an audio feed of media.ccc.de is a feed", () => {
    const audio = "https://media.ccc.de/c/39c3/podcast/mp3.xml";
    const { sources } = detect("https://example.org/", [rss(audio), ...cccLinks]);
    assert.deepEqual(sources, [{ kind: "feed", feedUrl: audio }]);
  });

  test("other pages of media.ccc.de offer nothing", () => {
    for (const path of ["", "recent", "b/congress", "c/", "v/", "search?q=linux"]) {
      const detected = detect(`https://media.ccc.de/${path}`, cccLinks);
      assert.deepEqual(detected, { sources: [], item: null }, path);
    }
  });

  test("a video's page on PyVideo is an item", () => {
    for (const host of ["pyvideo.org", "www.pyvideo.org"]) {
      const url = `https://${host}/north-bay-python-2026/an-economy-of-empathy.html`;
      assert.deepEqual(detect(url, []).item, { kind: "pyvideo", url });
    }
  });

  test("other PyVideo pages are no item", () => {
    for (const path of [
      "",
      "index.html",
      "events.html",
      "events/north-bay-python-2026.html",
      "speaker/kattni.html",
      "pages/about.html",
      "tag/django/",
      "feeds/all.rss.xml",
    ]) {
      assert.equal(detect(`https://pyvideo.org/${path}`, []).item, null, path);
    }
    assert.equal(detect("https://example.org/a/b.html", []).item, null);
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

    assert.equal(detect(`${show}/?i=1000732457061`, []).item?.kind, "podcast");
    assert.equal(detect(`${show}/`, []).sources[0]?.kind, "apple");
  });

  test("a page without links or patterns offers nothing", () => {
    assert.deepEqual(detect("https://example.org/", []), { sources: [], item: null });
  });
});
