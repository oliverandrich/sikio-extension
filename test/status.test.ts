// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { ApiError } from "@/utils/api";
import { pageStatus } from "@/utils/status";

const rss = (href: string) => ({ rel: "alternate", type: "application/rss+xml", href });
const VIDEO = "https://www.youtube.com/watch?v=abcdefghijk";
const CHANNEL = "UCabcdefghijklmnopqrstuv";
const CHANNEL_PAGE = `https://www.youtube.com/channel/${CHANNEL}`;

// A fake that records its calls and returns `answer` or throws it. A thrown answer returns never.
function recorder<R>(answer: R | Error) {
  const calls: unknown[][] = [];
  const fn = async (...args: unknown[]): Promise<R> => {
    calls.push(args);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { fn, calls };
}

// A match that reports `feedUrls` and `channelIds` as subscribed, as Sikio does.
function fakeMatch({
  feedUrls = [],
  channelIds = [],
}: { feedUrls?: string[]; channelIds?: string[] } = {}) {
  const calls: [string[], string[]][] = [];
  const match = async (urls: string[], ids: string[]) => {
    calls.push([urls, ids]);
    return {
      feed_urls: urls.filter((u) => feedUrls.includes(u)),
      channel_ids: ids.filter((i) => channelIds.includes(i)),
    };
  };
  return { match, calls };
}

describe("pageStatus", () => {
  test("a page with nothing to add is none and asks Sikio nothing", async () => {
    const { fn: lookup, calls: lookups } = recorder({ sources: [], item: null });
    const { match, calls: matches } = fakeMatch();
    const page = { url: "https://example.org/", links: [], lookup, match };
    assert.equal(await pageStatus(page), "none");
    assert.deepEqual([lookups, matches], [[], []]);
  });

  // Only the detected sources go to Sikio, never the page URL.
  test("a source page asks match with its feed URLs, without a lookup", async () => {
    const { fn: lookup, calls: lookups } = recorder({ sources: [], item: null });
    const { match, calls } = fakeMatch({ feedUrls: ["https://example.org/feed"] });

    const page = (url: string) => ({ url, links: [rss("/feed")], lookup, match });
    assert.equal(await pageStatus(page("https://example.org/")), "subscribed");
    assert.equal(await pageStatus(page("https://other.example.org/")), "available");
    assert.deepEqual(calls, [
      [["https://example.org/feed"], []],
      [["https://other.example.org/feed"], []],
    ]);
    assert.deepEqual(lookups, []);
  });

  test("a channel page asks match with its channel id", async () => {
    const { match, calls } = fakeMatch({ channelIds: [CHANNEL] });
    assert.equal(await pageStatus({ url: CHANNEL_PAGE, links: [], match }), "subscribed");
    assert.deepEqual(calls[0]?.[1], [CHANNEL]);
  });

  test("an item the library holds is in_library", async () => {
    const { fn: lookup, calls } = recorder({ sources: [], item: { title: "V", place: "queue" } });
    assert.equal(await pageStatus({ url: VIDEO, links: [], lookup }), "in_library");
    assert.deepEqual(calls, [[VIDEO]]);
  });

  // A subscription may have archived the episode, or the feed may lack it. It can still be added.
  test("an item the library lacks is available even on a subscribed source's page", async () => {
    const { fn: lookup } = recorder({ sources: [], item: { title: "Ep", place: null } });
    const { match, calls } = fakeMatch({ feedUrls: ["https://example.org/feed"] });
    const links = [rss("https://example.org/feed")];
    assert.equal(await pageStatus({ url: VIDEO, links, lookup, match }), "available");
    assert.deepEqual(calls, []);
  });

  // An item's place is known only from Sikio's lookup. Without one, a subscribed source shows.
  test("a subscribed source shows on an item page the lookup does not know", async () => {
    const { fn: lookup } = recorder({ sources: [], item: null });
    const { match } = fakeMatch({ feedUrls: ["https://example.org/feed"] });
    const links = [rss("https://example.org/feed")];
    assert.equal(await pageStatus({ url: VIDEO, links, lookup, match }), "subscribed");
  });

  // Such as a page on PyVideo whose video is not on YouTube.
  test("an item page Sikio finds nothing on is none", async () => {
    const { fn: lookup } = recorder({ sources: [], item: null });
    assert.equal(await pageStatus({ url: VIDEO, links: [], lookup }), "none");
  });

  test("an item page of which Sikio finds only the source is available", async () => {
    const { fn: lookup } = recorder({
      sources: [{ feed_url: "https://e.org/f", kind: "youtube", subscribed: false }],
      item: null,
    });
    assert.equal(await pageStatus({ url: VIDEO, links: [], lookup }), "available");
  });

  test("without a connection an item or a source is available", async () => {
    assert.equal(await pageStatus({ url: VIDEO, links: [] }), "available");
    const source = { url: "https://example.org/", links: [rss("/feed")] };
    assert.equal(await pageStatus(source), "available");
  });

  test("a lookup that throws before returning a promise falls back too", async () => {
    const lookup = () => {
      throw new ApiError(0, "invalid_instance");
    };
    assert.equal(await pageStatus({ url: VIDEO, links: [], lookup }), "available");
  });

  test("a failed lookup falls back to the page's sources", async () => {
    const { fn: lookup } = recorder<never>(new ApiError(0, "unreachable"));
    assert.equal(await pageStatus({ url: VIDEO, links: [], lookup }), "available");
  });

  // What the page offers is still known; the popup shows the rest.
  test("a failed match leaves the page available", async () => {
    const { fn: match } = recorder<never>(new ApiError(429, "rate_limited"));
    const page = { url: "https://example.org/", links: [rss("/feed")], match };
    assert.equal(await pageStatus(page), "available");
  });

  // Sikio refuses more than 50 values per list.
  test("match gets at most 50 feed URLs", async () => {
    const { match, calls } = fakeMatch({ feedUrls: ["https://e.org/f0"] });
    const links = Array.from({ length: 60 }, (_, n) => rss(`/f${n}`));
    assert.equal(await pageStatus({ url: "https://e.org/", links, match }), "subscribed");
    assert.equal(calls[0]?.[0].length, 50);
  });

  // Sikio has nothing to match for an Apple Podcasts page, which names no feed.
  test("a source without a feed URL or channel id asks no match", async () => {
    const { match, calls } = fakeMatch();
    const apple = "https://podcasts.apple.com/de/podcast/show/id1000";
    assert.equal(await pageStatus({ url: apple, links: [], match }), "available");
    assert.deepEqual(calls, []);
  });
});

// Sikio rejects news and blog feeds, so a page that links only those offers nothing.
describe("pageStatus with a feed check", () => {
  const checker = (answers: Record<string, boolean>) => {
    const asked: [string, string][] = [];
    const playable = async (url: string, pageUrl: string) => {
      asked.push([url, pageUrl]);
      return answers[url] ?? false;
    };
    return { playable, asked };
  };

  // Sikio learns nothing of a page whose feeds play nothing.
  test("a page whose feeds play nothing is none and asks no match", async () => {
    const { playable } = checker({});
    const { match, calls } = fakeMatch();
    const page = { url: "https://news.example.org/", links: [rss("/feed.rss")], playable, match };
    assert.equal(await pageStatus(page), "none");
    assert.deepEqual(calls, []);
  });

  test("only playable feeds go to match", async () => {
    const { playable } = checker({ "https://pod.example.org/mp3": true });
    const { match, calls } = fakeMatch();
    const links = [rss("/news.rss"), rss("/mp3")];
    const page = { url: "https://pod.example.org/", links, playable, match };
    assert.equal(await pageStatus(page), "available");
    assert.deepEqual(calls, [[["https://pod.example.org/mp3"], []]]);
  });

  test("the check gets the feed and the page", async () => {
    const { playable, asked } = checker({});
    await pageStatus({ url: "https://e.org/", links: [rss("/feed")], playable });
    assert.deepEqual(asked, [["https://e.org/feed", "https://e.org/"]]);
  });

  // The lookup decides an item page alone, so the feed is fetched only when it finds no item.
  test("an item the lookup finds needs no check", async () => {
    const { playable, asked } = checker({});
    const { fn: lookup } = recorder({ sources: [], item: { title: "V", place: null } });
    const links = [rss("https://e.org/feed")];
    assert.equal(await pageStatus({ url: VIDEO, links, lookup, playable }), "available");
    assert.deepEqual(asked, []);
  });

  test("YouTube sources need no check", async () => {
    const { playable, asked } = checker({});
    assert.equal(await pageStatus({ url: CHANNEL_PAGE, links: [], playable }), "available");
    assert.deepEqual(asked, []);
  });
});
