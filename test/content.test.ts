// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "vitest";
import { answerLinks, type ContentRuntime, reportScheme } from "@/utils/content";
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
  return { runtime, sent, listen: (message: unknown) => answers(listener, message) };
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

// Chrome does not reliably accept a promise returned from an onMessage listener.
test("answers links through sendResponse", () => {
  const { runtime, listen } = fakeRuntime();
  const links = [link({ rel: "alternate", type: "application/rss+xml" }, "https://example.org/feed")];
  answerLinks(runtime, { querySelectorAll: () => links } as unknown as Document);

  assert.deepEqual(listen("links"), [
    [{ rel: "alternate", type: "application/rss+xml", href: "https://example.org/feed" }],
  ]);
});

test("ignores other messages", () => {
  const { runtime, listen } = fakeRuntime();
  answerLinks(runtime, { querySelectorAll: () => [] } as unknown as Document);

  assert.deepEqual(listen({ type: "changed" }), []);
});

// PNG toolbar icons cannot follow the colour scheme, so the background picks their set.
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
