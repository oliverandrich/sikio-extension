// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
  answerLinks,
  type ContentRuntime,
  reportReady,
  reportScheme,
  reportSwaps,
} from "@/utils/content";
import type { PageLink } from "@/utils/detect";
import type { BackgroundMessage } from "@/utils/protocol";

type Listener = Parameters<ContentRuntime["onMessage"]["addListener"]>[0];

// A runtime that keeps its message listener and records what the content script sends.
function fakeRuntime(sendMessage?: ContentRuntime["sendMessage"]) {
  let listener: Listener = () => {};
  const sent: BackgroundMessage[] = [];
  const runtime: ContentRuntime = {
    onMessage: { addListener: (fn) => (listener = fn) },
    sendMessage:
      sendMessage ??
      (async (message) => {
        sent.push(message);
      }),
  };
  const ask = (message: unknown) =>
    new Promise<PageLink[]>((resolve) => listener(message, {}, resolve));
  return { runtime, sent, ask, listen: (message: unknown) => answers(listener, message) };
}

function answers(listener: Listener, message: unknown): PageLink[][] {
  const answered: PageLink[][] = [];
  listener(message, {}, (links) => answered.push(links));
  return answered;
}

const link = (attributes: Record<string, string>, href: string) => ({
  getAttribute: (name: string) => attributes[name] ?? null,
  href,
});

// A media query whose `matches` the test switches.
function scheme(dark: boolean) {
  const query = Object.assign(new EventTarget(), { matches: dark }) as unknown as MediaQueryList;
  const switchTo = (to: boolean) => {
    Object.assign(query, { matches: to });
    query.dispatchEvent(new Event("change"));
  };
  return { query, switchTo };
}

const PAGE = { href: "https://example.org/" };
const noFetch = () => assert.fail("no request expected");

// Chrome does not reliably accept a promise returned from an onMessage listener.
test("answers links through sendResponse", () => {
  const { runtime, listen } = fakeRuntime();
  const links = [link({ rel: "alternate", type: "application/rss+xml" }, "https://example.org/feed")];
  answerLinks(runtime, { querySelectorAll: () => links } as unknown as Document, PAGE, noFetch);

  assert.deepEqual(listen("links"), [
    [{ rel: "alternate", type: "application/rss+xml", href: "https://example.org/feed" }],
  ]);
});

// YouTube changes pages without a load and keeps the loaded page's feed link in the document.
describe("on YouTube", () => {
  const A = "UCaaaaaaaaaaaaaaaaaaaaaa";
  const B = "UCbbbbbbbbbbbbbbbbbbbbbb";
  const feed = (id: string) => `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;
  const feedLink = (id: string) => ({
    rel: "alternate",
    type: "application/rss+xml",
    href: feed(id),
  });

  // Loads channel A's page and returns how to navigate in it and ask for its links.
  function channelPage(loaded: string, fetchPage: (url: string) => Promise<Response>) {
    const { runtime, ask } = fakeRuntime();
    const { href, ...attributes } = feedLink(A);
    const location = { href: `https://www.youtube.com${loaded}` };
    const fetched: string[] = [];
    answerLinks(
      runtime,
      { querySelectorAll: () => [link(attributes, href)] } as unknown as Document,
      location,
      async (url) => {
        fetched.push(String(url));
        return fetchPage(String(url));
      },
    );
    const open = (path: string) => {
      location.href = `https://www.youtube.com${path}`;
      return ask("links");
    };
    return { open, fetched };
  }
  const page = async () => new Response(`<link rel="alternate" href="${feed(B)}">`);

  test("the loaded channel and its tabs keep their feed", async () => {
    const { open, fetched } = channelPage("/@a", page);

    for (const path of ["/@a", "/@a/videos", "/@A/about?x=1"]) {
      assert.deepEqual(await open(path), [feedLink(A)], path);
    }
    assert.deepEqual(fetched, []);
  });

  test("a page that is no channel has no feed after a channel", async () => {
    const { open, fetched } = channelPage("/@a", page);

    for (const path of ["/", "/watch?v=abcdefghijk", "/feed/subscriptions"]) {
      assert.deepEqual(await open(path), [], path);
    }
    assert.deepEqual(fetched, []);
  });

  test("another channel's feed comes from its own page, read once", async () => {
    const { open, fetched } = channelPage("/@a", page);

    assert.deepEqual(await open("/@b/videos"), [feedLink(B)]);
    assert.deepEqual(await open("/@b"), [feedLink(B)]);
    assert.deepEqual(fetched, ["https://www.youtube.com/@b"]);
    assert.deepEqual(await open("/@a"), [feedLink(A)]);
  });

  test("older channel addresses name their channel in two parts", async () => {
    const { open, fetched } = channelPage("/c/a", page);

    assert.deepEqual(await open("/c/a/videos"), [feedLink(A)]);
    assert.deepEqual(await open("/user/b"), [feedLink(B)]);
    assert.deepEqual(fetched, ["https://www.youtube.com/user/b"]);
  });

  // The address of /channel/<id> names the channel, so detect() needs no link.
  test("a channel id in the address needs no request", async () => {
    const { open, fetched } = channelPage("/@a", page);

    assert.deepEqual(await open(`/channel/${B}`), []);
    assert.deepEqual(fetched, []);
  });

  test("a failed request offers nothing and is tried again", async () => {
    let fail = true;
    const { open } = channelPage("/@a", async () => {
      if (fail) throw new TypeError("offline");
      return page();
    });

    assert.deepEqual(await open("/@b"), []);
    fail = false;
    assert.deepEqual(await open("/@b"), [feedLink(B)]);
  });

  // YouTube may answer with an error or a consent page for a while.
  test("an answer without a feed is tried again", async () => {
    const answers = [
      new Response(`busy ${feed(A)}`, { status: 429 }),
      new Response("Before you continue"),
      await page(),
    ];
    const { open } = channelPage("/@a", async () => answers.shift() ?? assert.fail("no answer"));

    assert.deepEqual(await open("/@b"), []);
    assert.deepEqual(await open("/@b"), []);
    assert.deepEqual(await open("/@b"), [feedLink(B)]);
  });
});

test("ignores other messages", () => {
  const { runtime, listen } = fakeRuntime();
  answerLinks(runtime, { querySelectorAll: () => [] } as unknown as Document, PAGE, noFetch);

  assert.deepEqual(listen({ type: "changed" }), []);
});

// PNG toolbar icons cannot follow the colour scheme, so the background picks their set.
test("reports that it answers from now on", () => {
  const { runtime, sent } = fakeRuntime();
  reportReady(runtime);
  assert.deepEqual(sent, [{ type: "ready" }]);
});

test("reports the colour scheme on load and on every change", () => {
  const { runtime, sent } = fakeRuntime();
  const { query, switchTo } = scheme(true);
  reportScheme(runtime, query);
  switchTo(false);

  assert.deepEqual(sent, [
    { type: "scheme", dark: true },
    { type: "scheme", dark: false },
  ]);
});

// A content script left over from an updated extension throws on sendMessage.
test("a failed scheme report throws nothing", () => {
  const { runtime } = fakeRuntime(() => {
    throw new Error("Extension context invalidated.");
  });
  reportScheme(runtime, scheme(false).query);
});

// media.ccc.de swaps its pages through Turbolinks, after the address has changed.
test("a page swapped in by Turbolinks is reported", () => {
  const { runtime, sent } = fakeRuntime();
  const document = new EventTarget();
  reportSwaps(runtime, document);
  assert.deepEqual(sent, []);
  document.dispatchEvent(new Event("turbolinks:load"));
  assert.deepEqual(sent, [{ type: "swapped" }]);
});
