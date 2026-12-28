// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, type MockInstance, test, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { startBackground } from "@/utils/background";
import { t } from "@/utils/i18n";
import {
  connectingItem,
  connectResultItem,
  darkItem,
  instanceItem,
  readSettings,
  exchangingItem,
  signInTabsItem,
  tokenItem,
} from "@/utils/settings";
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

  // Firefox reports a small page as complete before its content script listens. Sikio may read a
  // page for seconds, so the page goes there once.
  test("a page is looked up once its content script listens, and only once", async () => {
    await instanceItem.setValue("https://sikio.example.org/");
    await tokenItem.setValue("secret");
    const sikio = fakeFetch({ body: { sources: [], item: { title: "V", place: "queue" } } });
    vi.stubGlobal("fetch", sikio.fetch);
    vi.mocked(fakeBrowser.tabs.sendMessage).mockImplementationOnce(async (tabId: number) => {
      askedLinks.push(tabId);
      return undefined;
    });
    startBackground();
    const tabId = await complete(VIDEO);
    await vi.waitFor(() => assert.deepEqual(askedLinks, [tabId]));
    assert.equal(sikio.requests.length, 0);

    const sender = { tab: { id: tabId } };
    await fakeBrowser.runtime.onMessage.trigger({ type: "ready" }, sender as never, () => {});

    await vi.waitFor(() => assert.ok(iconOf(tabId)));
    assert.deepEqual(askedLinks, [tabId, tabId]);
    assert.equal(sikio.requests.length, 1);
  });

  // A tab may show a page without a content script, such as a store, before the next page.
  test("a content script that reports before the page completes starts no reading", async () => {
    await connect();
    vi.mocked(fakeBrowser.tabs.sendMessage).mockResolvedValueOnce(undefined);
    startBackground();
    const tabId = await complete("https://addons.mozilla.org/");
    await vi.waitFor(() => assert.ok(iconOf(tabId)));

    const sender = { tab: { id: tabId } };
    await fakeBrowser.runtime.onMessage.trigger({ type: "ready" }, sender as never, () => {});
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.deepEqual(askedLinks, []);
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

// iOS suspends the options page while the sign-in tab covers it, so the background finishes the
// connection. After a switch to another app, Safari has cleared storage.session and numbered the
// tabs anew.
describe("connecting", () => {
  const INSTANCE = "https://sikio.example.org/";
  const sender = { tab: { id: 99 } };

  async function signIn() {
    const message = { type: "connect", instance: INSTANCE, client: "Safari on iOS" };
    await fakeBrowser.runtime.onMessage.trigger(message, sender as never, () => {});
    return vi.waitFor(async () => (await connectingItem.getValue()) ?? assert.fail("no sign-in"));
  }
  const reach = (tabId: number, url: string) =>
    fakeBrowser.tabs.onUpdated.trigger(tabId, { url }, { id: tabId, url } as never);
  const openTabs = () =>
    vi.waitFor(async () => (await signInTabsItem.getValue()) ?? assert.fail("no tabs"));
  const result = () =>
    vi.waitFor(async () => (await connectResultItem.getValue()) ?? assert.fail("no result"));

  test("the background exchanges the code", async () => {
    const { fetch, sent } = fakeFetch({ body: { token: "the token" } });
    vi.stubGlobal("fetch", fetch);
    const update = vi.spyOn(fakeBrowser.tabs, "update").mockResolvedValue({} as never);
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    await reach(tab, `${INSTANCE}extension/connected#state=${state}&code=c`);

    assert.deepEqual(await result(), { previous: null });
    assert.equal(sent(0).url, `${INSTANCE}api/v1/token`);
    const { instance, token, client } = await readSettings();
    assert.deepEqual([instance, token, client], [INSTANCE, "the token", "Safari on iOS"]);
    assert.equal(await connectingItem.getValue(), null);
    await vi.waitFor(() => assert.deepEqual(update.mock.calls[0], [99, { active: true }]));
  });

  test("the sign-in survives a new background with other tab ids and an empty session", async () => {
    vi.stubGlobal("fetch", fakeFetch({ body: { token: "the token" } }).fetch);
    const remove = vi.spyOn(fakeBrowser.tabs, "remove").mockResolvedValue(undefined as never);
    const options = vi.spyOn(fakeBrowser.runtime, "openOptionsPage").mockResolvedValue(undefined);
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    await fakeBrowser.storage.session.clear();
    fakeBrowser.tabs.onUpdated.removeAllListeners();
    fakeBrowser.tabs.onRemoved.removeAllListeners();
    startBackground();
    // The old id now belongs to a tab without a part in the sign-in.
    await fakeBrowser.tabs.onRemoved.trigger(tab, { windowId: 0, isWindowClosing: false });

    await reach(tab + 50, `${INSTANCE}extension/connected#state=${state}&code=c`);

    assert.deepEqual(await result(), { previous: null });
    assert.equal(await tokenItem.getValue(), "the token");
    assert.deepEqual(remove.mock.calls, [[tab + 50]]);
    await vi.waitFor(() => assert.equal(options.mock.calls.length, 1));
  });

  test("the access to the previous Sikio goes", async () => {
    await instanceItem.setValue("https://old.example.org/");
    vi.stubGlobal("fetch", fakeFetch({ body: { token: "t" } }).fetch);
    const remove = vi.spyOn(fakeBrowser.permissions, "remove").mockResolvedValue(true as never);
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    await reach(tab, `${INSTANCE}extension/connected#state=${state}&code=c`);
    assert.deepEqual(await result(), { previous: "https://old.example.org/" });
    assert.deepEqual(remove.mock.calls, [[{ origins: ["https://old.example.org/*"] }]]);
  });

  test("a refusal is reported and keeps the connection", async () => {
    await tokenItem.setValue("kept");
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    await reach(tab, `${INSTANCE}extension/connected#state=${state}&error=access_denied`);
    assert.deepEqual(await result(), { error: { code: "access_denied" } });
    assert.equal(await tokenItem.getValue(), "kept");
  });

  test("a closed sign-in tab cancels and shows the options page", async () => {
    const update = vi.spyOn(fakeBrowser.tabs, "update").mockResolvedValue({} as never);
    startBackground();
    await signIn();
    const { tab } = await openTabs();
    await fakeBrowser.tabs.onRemoved.trigger(tab, { windowId: 0, isWindowClosing: false });
    assert.deepEqual(await result(), { error: { code: "cancelled" } });
    assert.equal(await connectingItem.getValue(), null);
    await vi.waitFor(() => assert.deepEqual(update.mock.calls, [[99, { active: true }]]));
  });

  test("a tab closed while the sign-in is being stored cancels", async () => {
    let created = 0;
    const create = fakeBrowser.tabs.create.bind(fakeBrowser.tabs);
    vi.spyOn(fakeBrowser.tabs, "create").mockImplementation(async (properties) => {
      const tab = await create(properties);
      created = tab.id ?? 0;
      fakeBrowser.tabs.onRemoved.trigger(created, { windowId: 0, isWindowClosing: false });
      return tab;
    });
    startBackground();
    const message = { type: "connect", instance: INSTANCE, client: "C" };
    await fakeBrowser.runtime.onMessage.trigger(message, sender as never, () => {});
    assert.deepEqual(await result(), { error: { code: "cancelled" } });
  });

  test("a closed options page opens again with the result", async () => {
    vi.stubGlobal("fetch", fakeFetch({ body: { token: "t" } }).fetch);
    vi.spyOn(fakeBrowser.tabs, "update").mockRejectedValue(new Error("No tab with id: 99"));
    const options = vi.spyOn(fakeBrowser.runtime, "openOptionsPage").mockResolvedValue(undefined);
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    await reach(tab, `${INSTANCE}extension/connected#state=${state}&code=c`);
    await vi.waitFor(() => assert.equal(options.mock.calls.length, 1));
  });

  // Sikio accepts a code once.
  test("a redirect reported twice is exchanged once", async () => {
    const { fetch, requests } = fakeFetch({ body: { token: "t" } }, { status: 400, body: {} });
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(fakeBrowser.tabs, "update").mockResolvedValue({} as never);
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    const url = `${INSTANCE}extension/connected#state=${state}&code=c`;
    await Promise.all([reach(tab, url), reach(tab, url)]);
    assert.deepEqual(await result(), { previous: null });
    assert.equal(requests.filter((r) => String(r.url).endsWith("/api/v1/token")).length, 1);
  });

  test("connecting again closes the first sign-in tab without a cancellation", async () => {
    startBackground();
    const first = await signIn();
    const { tab } = await openTabs();
    await fakeBrowser.runtime.onMessage.trigger(
      { type: "connect", instance: INSTANCE, client: "C" },
      sender as never,
      () => {},
    );
    await vi.waitFor(async () => {
      const open = (await signInTabsItem.getValue())?.tab;
      assert.ok(open !== undefined && open !== tab);
    });
    await fakeBrowser.tabs.onRemoved.trigger(tab, { windowId: 0, isWindowClosing: false });
    const ids = (await fakeBrowser.tabs.query({})).map(({ id }) => id);
    assert.ok(!ids.includes(tab));
    assert.notEqual((await connectingItem.getValue())?.state, first.state);
    assert.equal(await connectResultItem.getValue(), null);
  });

  // The code is spent, so a new background cannot finish the exchange.
  test("an exchange the browser interrupted is reported", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    await reach(tab, `${INSTANCE}extension/connected#state=${state}&code=c`);
    await vi.waitFor(async () => assert.equal(await exchangingItem.getValue(), true));
    startBackground();
    assert.deepEqual(await result(), { error: { code: "general" } });
    assert.equal(await exchangingItem.getValue(), null);
  });

  // Another page could send a tab to the address with a code of its own.
  test("another address or another state changes nothing", async () => {
    startBackground();
    const { state } = await signIn();
    const { tab } = await openTabs();
    await reach(tab, `${INSTANCE}login/#state=${state}&code=c`);
    await reach(tab, `${INSTANCE}extension/connected#state=forged&code=c`);
    await reach(tab, `${INSTANCE}extension/connected`);
    await fakeBrowser.tabs.onRemoved.trigger(tab + 1, { windowId: 0, isWindowClosing: false });
    assert.equal((await connectingItem.getValue())?.state, state);
    assert.equal(await connectResultItem.getValue(), null);
  });
});
