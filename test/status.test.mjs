// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ApiError } from "../extension/api.mjs";
import { pageAction, pageStatus } from "../extension/status.mjs";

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

describe("pageAction", () => {
  test("none hides the page action", () => {
    assert.equal(pageAction("none"), null);
  });

  test("every other state has its own title and an icon", () => {
    const shown = ["available", "subscribed", "in_library"].map(pageAction);
    assert.equal(new Set(shown.map((a) => a.title)).size, 3);
    assert.ok(shown.every((a) => a.icon.endsWith(".svg")));
    assert.notEqual(pageAction("available").icon, pageAction("subscribed").icon);
  });
});
