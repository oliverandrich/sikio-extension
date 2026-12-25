// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, type MockInstance, test, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { startBackground } from "@/utils/background";
import { t } from "@/utils/i18n";
import { darkItem, instanceItem, tokenItem } from "@/utils/settings";
import { toolbarState } from "@/utils/toolbar";
import { type FakeResponse, fakeFetch } from "./fakes";

const VIDEO = "https://www.youtube.com/watch?v=abcdefghijk";

// fake-browser does not implement setIcon.
let setIcon: MockInstance<(details: { tabId?: number; path?: unknown }) => Promise<void>>;
let askedLinks: number[];

beforeEach(() => {
  fakeBrowser.reset();
  setIcon = vi.spyOn(fakeBrowser.action, "setIcon").mockResolvedValue(undefined) as never;
  askedLinks = [];
  vi.spyOn(fakeBrowser.tabs, "sendMessage").mockImplementation(async (tabId: number) => {
    askedLinks.push(tabId);
    return [];
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function connect(...responses: FakeResponse[]) {
  await instanceItem.setValue("https://sikio.example.org/");
  await tokenItem.setValue("secret");
  vi.stubGlobal("fetch", fakeFetch(...responses).fetch);
}

// Reports a tab whose page completed loading, as the browser does.
async function complete(url: string) {
  const tab = await fakeBrowser.tabs.create({ url });
  await fakeBrowser.tabs.onUpdated.trigger(tab.id ?? 0, { status: "complete" }, tab);
  return tab.id ?? 0;
}

const iconOf = (tabId: number) =>
  setIcon.mock.calls.findLast(([details]) => details.tabId === tabId)?.[0];

describe("background", () => {
  test("without a connection a page shows nothing to add and is not read", async () => {
    startBackground();
    const tabId = await complete("https://example.org/");

    await vi.waitFor(() =>
      assert.deepEqual(iconOf(tabId), { tabId, path: toolbarState("none", { png: true }).icon }),
    );
    assert.deepEqual(askedLinks, []);
  });

  test("a video in the library shows the off icon and its place", async () => {
    await connect({ body: { sources: [], item: { title: "V", place: "queue" } } });
    startBackground();
    const tabId = await complete(VIDEO);

    await vi.waitFor(async () =>
      assert.equal(await fakeBrowser.action.getTitle({ tabId }), t(toolbarState("in_library").title)),
    );
    assert.deepEqual(iconOf(tabId)?.path, toolbarState("in_library", { png: true }).icon);
  });

  // A tab opened before the extension was reloaded has no content script. Safari then answers
  // with undefined.
  test("a video in a tab without a content script still shows its place", async () => {
    await connect({ body: { sources: [], item: { title: "V", place: "queue" } } });
    vi.mocked(fakeBrowser.tabs.sendMessage).mockResolvedValue(undefined);
    startBackground();
    const tabId = await complete(VIDEO);

    await vi.waitFor(async () =>
      assert.equal(await fakeBrowser.action.getTitle({ tabId }), t(toolbarState("in_library").title)),
    );
  });

  // The address changes before the page's links do, so the first answer may be the old page's.
  test("a page swapped in place is read again", async () => {
    await connect();
    startBackground();
    const tabId = await complete("https://media.ccc.de/b/congress");
    await vi.waitFor(() => assert.ok(iconOf(tabId)));
    askedLinks.length = 0;

    const sender = { tab: { id: tabId } };
    await fakeBrowser.runtime.onMessage.trigger({ type: "swapped" }, sender as never, () => {});

    await vi.waitFor(() => assert.deepEqual(askedLinks, [tabId]));
  });

  // The popup changed the library, so the answer from before must not show again.
  test("a change made in the popup drops the kept answers of every tab", async () => {
    startBackground();
    const tabId = await complete(VIDEO);
    await fakeBrowser.storage.session.set({
      [`preview:${tabId}`]: { url: VIDEO },
      "preview:99": { url: VIDEO },
    });

    await fakeBrowser.runtime.sendMessage({ type: "changed", tabId });

    await vi.waitFor(async () => {
      const kept = Object.keys(await fakeBrowser.storage.session.get(null));
      assert.deepEqual(kept.filter((name) => name.startsWith("preview:")), []);
    });
  });

  // Another account has other subscriptions, so no popup may show the previous one's.
  test("a new connection drops every kept answer", async () => {
    startBackground();
    await fakeBrowser.storage.session.set({ "preview:1": { url: VIDEO }, "feed:x": 1 });

    await tokenItem.setValue("other");

    await vi.waitFor(async () => {
      const kept = await fakeBrowser.storage.session.get(null);
      assert.ok(!("preview:1" in kept));
      assert.ok("feed:x" in kept);
    });
  });

  // A 401 means the account disconnected the extension in Sikio.
  test("a rejected token is dropped", async () => {
    await connect({ status: 401, body: { error: "invalid_token" } });
    startBackground();
    await complete(VIDEO);

    await vi.waitFor(async () => assert.equal(await tokenItem.getValue(), null));
  });

  // A scheme change only swaps the icon set, so no page is read again.
  test("a dark scheme redraws each tab's icon from its kept status", async () => {
    await connect();
    startBackground();
    const tabId = await complete("https://example.org/");
    await vi.waitFor(() => assert.ok(iconOf(tabId)));
    askedLinks.length = 0;

    await fakeBrowser.runtime.sendMessage({ type: "scheme", dark: true });

    const dark = toolbarState("none", { png: true, dark: true }).icon;
    await vi.waitFor(() => assert.deepEqual(iconOf(tabId), { tabId, path: dark }));
    assert.equal(await darkItem.getValue(), true);
    assert.deepEqual(askedLinks, []);
  });

  test("a closed tab drops what was kept for it", async () => {
    startBackground();
    const tabId = await complete("https://example.org/");
    await vi.waitFor(async () =>
      assert.ok(`status:${tabId}` in (await fakeBrowser.storage.session.get(null))),
    );

    await fakeBrowser.tabs.onRemoved.trigger(tabId, { windowId: 0, isWindowClosing: false });

    await vi.waitFor(async () =>
      assert.deepEqual(await fakeBrowser.storage.session.get(null), {}),
    );
  });
});
