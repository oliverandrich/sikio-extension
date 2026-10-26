// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ApiError } from "../extension/api.mjs";
import { pageStatus, toolbarState } from "../extension/status.mjs";

const rss = (href) => ({ rel: "alternate", type: "application/rss+xml", href });
const VIDEO = "https://www.youtube.com/watch?v=abcdefghijk";
const subscriptions = [{ feed_url: "https://example.org/feed", channel_id: null }];

// A lookup that records its URLs and returns `answer` or throws it.
function fakeLookup(answer) {
  const urls = [];
  const lookup = async (url) => {
    urls.push(url);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { lookup, urls };
}

describe("pageStatus", () => {
  test("a page with nothing to add is none and asks no lookup", async () => {
    const { lookup, urls } = fakeLookup({ sources: [], item: null });
    const page = { url: "https://example.org/", links: [], subscriptions, lookup };
    assert.equal(await pageStatus(page), "none");
    assert.deepEqual(urls, []);
  });

  // Sources are matched locally. Only an item page goes to Sikio.
  test("a source page is matched without a lookup", async () => {
    const { lookup, urls } = fakeLookup({ sources: [], item: null });

    const page = (url) => ({ url, links: [rss("/feed")], subscriptions, lookup });
    assert.equal(await pageStatus(page("https://example.org/")), "subscribed");
    assert.equal(await pageStatus(page("https://other.example.org/")), "available");
    assert.deepEqual(urls, []);
  });

  test("an item the library holds is in_library", async () => {
    const { lookup, urls } = fakeLookup({ sources: [], item: { title: "V", place: "queue" } });
    assert.equal(await pageStatus({ url: VIDEO, links: [], subscriptions, lookup }), "in_library");
    assert.deepEqual(urls, [VIDEO]);
  });

  // A subscription may have archived the episode, or the feed may lack it. It can still be added.
  test("an item the library lacks is available even on a subscribed source's page", async () => {
    const { lookup } = fakeLookup({ sources: [], item: { title: "Ep", place: null } });
    const links = [rss("https://example.org/feed")];
    assert.equal(await pageStatus({ url: VIDEO, links, subscriptions, lookup }), "available");
  });

  test("an item the library lacks is available", async () => {
    const { lookup } = fakeLookup({ sources: [], item: { title: "V", place: null } });
    assert.equal(await pageStatus({ url: VIDEO, links: [], subscriptions, lookup }), "available");
  });

  test("without a connection an item is available and nothing is sent", async () => {
    assert.equal(await pageStatus({ url: VIDEO, links: [], subscriptions: [] }), "available");
  });

  test("a lookup that throws before returning a promise falls back too", async () => {
    const lookup = () => {
      throw new ApiError(0, "invalid_instance");
    };
    assert.equal(await pageStatus({ url: VIDEO, links: [], subscriptions, lookup }), "available");
  });

  // A failed lookup leaves what the page shows locally.
  test("a failed lookup falls back to the local state", async () => {
    const { lookup } = fakeLookup(new ApiError(0, "unreachable"));
    assert.equal(await pageStatus({ url: VIDEO, links: [], subscriptions, lookup }), "available");
  });
});

// Sikio rejects news and blog feeds, so a page that links only those offers nothing.
describe("pageStatus with a feed check", () => {
  const checker = (answers) => {
    const asked = [];
    const playable = async (url, pageUrl) => {
      asked.push([url, pageUrl]);
      return answers[url] ?? false;
    };
    return { playable, asked };
  };

  test("a page whose feeds play nothing is none", async () => {
    const { playable } = checker({});
    const links = [rss("/feed.rss")];
    const page = { url: "https://news.example.org/", links, subscriptions, playable };
    assert.equal(await pageStatus(page), "none");
  });

  test("a page with a playable feed among others is available", async () => {
    const { playable } = checker({ "https://pod.example.org/mp3": true });
    const links = [rss("/news.rss"), rss("/mp3")];
    const page = { url: "https://pod.example.org/", links, subscriptions, playable };
    assert.equal(await pageStatus(page), "available");
  });

  test("the check gets the feed and the page", async () => {
    const { playable, asked } = checker({});
    const page = { url: "https://e.org/", links: [rss("/feed")], subscriptions, playable };
    await pageStatus(page);
    assert.deepEqual(asked, [["https://e.org/feed", "https://e.org/"]]);
  });

  // The lookup decides an item page alone, so the feed is fetched only when it finds no item.
  test("an item the lookup finds needs no check", async () => {
    const { playable, asked } = checker({});
    const { lookup } = fakeLookup({ sources: [], item: { title: "V", place: null } });
    const links = [rss("https://e.org/feed")];
    const page = { url: VIDEO, links, subscriptions, lookup, playable };
    assert.equal(await pageStatus(page), "available");
    assert.deepEqual(asked, []);
  });

  test("an item page without a lookup needs no check", async () => {
    const { playable, asked } = checker({});
    const page = { url: VIDEO, links: [rss("https://e.org/feed")], subscriptions, playable };
    assert.equal(await pageStatus(page), "available");
    assert.deepEqual(asked, []);
  });

  test("YouTube sources and subscribed pages need no check", async () => {
    const { playable, asked } = checker({});
    const channel = "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv";
    const page = { url: channel, links: [], subscriptions, playable };
    assert.equal(await pageStatus(page), "available");

    const known = { url: "https://example.org/", links: [rss("/feed")], subscriptions, playable };
    assert.equal(await pageStatus(known), "subscribed");
    assert.deepEqual(asked, []);
  });
});

describe("toolbarState", () => {
  // The logo is in colour only where there is something to add. No badge marks the rest.
  test("only available shows the logo in colour", () => {
    assert.equal(toolbarState("available").icon, "icons/sikio.svg");
    for (const status of ["none", "subscribed", "in_library"]) {
      assert.equal(toolbarState(status).icon, "icons/sikio-off.svg", status);
    }
  });

  test("every state has its own title", () => {
    const states = ["none", "available", "subscribed", "in_library"];
    assert.equal(new Set(states.map((s) => toolbarState(s).title)).size, states.length);
  });
});
