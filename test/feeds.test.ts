// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { feedChecker, fetchable, playableFeed } from "@/utils/feeds";
import { fakeFetch, fakeStorage } from "./fakes";

const rss = (body: string, attrs = "") =>
  `<?xml version="1.0"?><rss version="2.0"${attrs}>` +
  `<channel><title>T</title>${body}</channel></rss>`;
const item = (inner: string) => `<item><title>I</title>${inner}</item>`;

// The rules follow Sikio's parser, which rejects feeds without anything to play.
describe("playableFeed", () => {
  test("an item with an audio enclosure is a podcast", () => {
    const mp3 = item('<enclosure url="a.mp3" type="audio/mpeg" length="1"/>');
    assert.equal(playableFeed(rss(mp3)), true);
    assert.equal(playableFeed(rss(item("<enclosure type='application/ogg' url='a.ogg'/>"))), true);
  });

  test("a podcast namespace marks a podcast, even without items", () => {
    const itunes = ' xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"';
    const podcast = ' xmlns:podcast="https://podcastindex.org/namespace/1.0"';
    assert.equal(playableFeed(rss("", itunes)), true);
    assert.equal(playableFeed(rss("", podcast)), true);
  });

  test("PeerTube is known by its generator or by an embedded video item", () => {
    assert.equal(playableFeed(rss("<generator>PeerTube</generator>")), true);
    const video = item(
      '<media:embed url="https://v.e.org/embed/1"/><enclosure type="video/mp4" url="v"/>',
    );
    assert.equal(playableFeed(rss(video)), true);
  });

  test("news and blog feeds are not playable", () => {
    assert.equal(playableFeed(rss(item("<description>News</description>"))), false);
    assert.equal(playableFeed(rss(item('<enclosure url="a.jpg" type="image/jpeg"/>'))), false);
    // A video enclosure without an embed is no PeerTube item, as in Sikio.
    assert.equal(playableFeed(rss(item('<enclosure type="video/mp4" url="v"/>'))), false);
  });

  // Post text may quote markup that is no element of the feed.
  test("markup inside CDATA and comments does not count", () => {
    const quoted = item('<description><![CDATA[<enclosure type="audio/mpeg"/>]]></description>');
    assert.equal(playableFeed(rss(quoted)), false);
    assert.equal(playableFeed(rss(item('<!-- <enclosure type="audio/mpeg"/> -->'))), false);
  });

  // The prefix may end inside a CDATA section or comment.
  test("markup in an unclosed CDATA section or comment does not count", () => {
    const head = '<?xml version="1.0"?><rss version="2.0"><channel><item><title>I</title>';
    const enclosure = '<enclosure type="audio/mpeg" url="a.mp3"/>';
    assert.equal(playableFeed(`${head}<description><![CDATA[${enclosure}`), false);
    assert.equal(playableFeed(`${head}<!-- ${enclosure}`), false);
  });

  test("every enclosure of an item counts", () => {
    const image = '<enclosure type="image/jpeg" url="a.jpg"/>';
    const audio = '<enclosure type="audio/mpeg" url="a.mp3"/>';
    assert.equal(playableFeed(rss(item(image + audio))), true);
  });

  test("only the type attribute names the type", () => {
    const enclosure = '<enclosure data-type="audio/mpeg" type="image/png" url="a.png"/>';
    assert.equal(playableFeed(rss(item(enclosure))), false);
  });

  test("Atom and anything else is not playable", () => {
    assert.equal(playableFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry/></feed>'), false);
    assert.equal(playableFeed("<html><body>Not found</body></html>"), false);
    // Sikio reads RSS for podcasts, so an item outside an <rss> root does not count.
    const audio = item('<enclosure type="audio/mpeg" url="a.mp3"/>');
    assert.equal(playableFeed(`<rdf:RDF>${audio}</rdf:RDF>`), false);
  });
});

const PODCAST = rss(item('<enclosure type="audio/mpeg" url="a.mp3"/>'));
const URL_A = "https://e.org/feed";
const PAGE = "https://e.org/";
const HOUR_MS = 60 * 60 * 1000;

// A page must not make the extension send requests into the local network.
describe("fetchable", () => {
  test("an https feed on a public host is fetched from any page", () => {
    assert.equal(fetchable("https://feeds.example.net/pod.xml", PAGE), true);
  });

  test("an http feed is fetched only from a page on its host", () => {
    assert.equal(fetchable("http://e.org/feed", "https://other.org/"), false);
    assert.equal(fetchable("http://e.org/feed", "http://e.org/page"), true);
  });

  test("a local or private host is fetched only from a page on that host", () => {
    for (const feed of [
      "https://localhost/feed",
      "https://app.localhost/feed",
      "https://127.0.0.1/feed",
      "https://10.0.0.1/feed",
      "https://172.16.0.1/feed",
      "https://192.168.1.1/feed",
      "https://169.254.169.254/feed",
      "https://0.0.0.0/feed",
      "https://3232235777/feed",
      "https://[::1]/feed",
      "https://[::]/feed",
      "https://[fd00::1]/feed",
      "https://[fe80::1]/feed",
      "https://[::ffff:192.168.1.1]/feed",
      "https://router/feed",
      "https://nas.local/feed",
    ]) {
      assert.equal(fetchable(feed, PAGE), false, feed);
    }
    assert.equal(fetchable("http://localhost:4000/feed", "http://localhost:4000/"), true);
  });
});

describe("feedChecker", () => {
  test("fetches a feed once without cookies and with a timeout, and keeps the answer", async () => {
    const { fetch, requests, sent } = fakeFetch({ raw: PODCAST });
    const playable = feedChecker({ fetch, storage: fakeStorage() });

    assert.equal(await playable(URL_A, PAGE), true);
    assert.equal(await playable(URL_A, PAGE), true);
    assert.equal(requests.length, 1);
    assert.equal(sent(0).url, URL_A);
    assert.equal(sent(0).credentials, "omit");
    assert.ok(sent(0).signal instanceof AbortSignal);
  });

  test("an answer older than a day is fetched again", async () => {
    let now = 0;
    const { fetch, requests } = fakeFetch({ raw: PODCAST }, { raw: PODCAST });
    const playable = feedChecker({ fetch, storage: fakeStorage(), now: () => now });

    await playable(URL_A, PAGE);
    now = 24 * HOUR_MS + 1;
    await playable(URL_A, PAGE);
    assert.equal(requests.length, 2);
  });

  // A dead feed link would otherwise hold every page update until the timeout.
  test("a failed fetch is not playable and kept for an hour", async () => {
    let now = 0;
    const { fetch, requests } = fakeFetch(new TypeError("offline"), { status: 404, raw: "" }, {
      raw: PODCAST,
    });
    const playable = feedChecker({ fetch, storage: fakeStorage(), now: () => now });

    assert.equal(await playable(URL_A, PAGE), false);
    now = HOUR_MS - 1;
    assert.equal(await playable(URL_A, PAGE), false);
    assert.equal(requests.length, 1);
    now = HOUR_MS + 1;
    assert.equal(await playable(URL_A, PAGE), false);
    now = 2 * HOUR_MS + 2;
    assert.equal(await playable(URL_A, PAGE), true);
    assert.equal(requests.length, 3);
  });

  test("concurrent checks of a feed share one request", async () => {
    const { fetch, requests } = fakeFetch({ raw: PODCAST });
    const playable = feedChecker({ fetch, storage: fakeStorage() });

    assert.deepEqual(await Promise.all([playable(URL_A, PAGE), playable(URL_A, PAGE)]), [
      true,
      true,
    ]);
    assert.equal(requests.length, 1);
  });

  test("a failing storage still answers from the feed", async () => {
    const { fetch } = fakeFetch({ raw: PODCAST });
    const fail = async () => {
      throw new Error("quota");
    };
    const playable = feedChecker({ fetch, storage: { get: fail, set: fail, remove: fail } });

    assert.equal(await playable(URL_A, PAGE), true);
  });

  test("a feed that is not fetchable is not playable and sends nothing", async () => {
    const { fetch, requests } = fakeFetch({ raw: PODCAST });
    const playable = feedChecker({ fetch, storage: fakeStorage() });

    assert.equal(await playable("http://192.168.1.1/feed", PAGE), false);
    assert.equal(requests.length, 0);
  });

  // The root element and the first items come first, which is all the rules need.
  test("reads no more than the start of a large feed", { timeout: 5000 }, async () => {
    const chunk = new TextEncoder().encode(item("<description>x</description>").repeat(100));
    let pulled = 0;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(PODCAST.replace("</channel></rss>", "")));
      },
      pull(controller) {
        pulled += chunk.length;
        controller.enqueue(chunk);
      },
    });
    const fetch = async () => new Response(body);

    assert.equal(await feedChecker({ fetch, storage: fakeStorage() })(URL_A, PAGE), true);
    assert.ok(pulled < 1024 * 1024, `read ${pulled} bytes`);
  });
});
