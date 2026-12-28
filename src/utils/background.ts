// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Browser, browser } from "#imports";
import { createClient, hostPattern, instanceBase, type LookupResult } from "./api";
import {
  ConnectError,
  type ConnectResult,
  dropRejectedToken,
  exchangeRedirect,
  isRedirect,
  openSignIn,
} from "./connect";
import { hasCode } from "./errors";
import { feedChecker } from "./feeds";
import { t } from "./i18n";
import { dropPreview, dropPreviews, prepare } from "./previews";
import type { BackgroundMessage } from "./protocol";
import {
  connectingItem,
  connectResultItem,
  darkItem,
  exchangingItem,
  instanceItem,
  prefetchItem,
  readSettings,
  saveConnection,
  signInTabsItem,
  tokenItem,
} from "./settings";
import { type PageStatus, pageStatus } from "./status";
import { pageLinks } from "./tabs";
import { dropStatus, keepStatus, redraw, toolbarState } from "./toolbar";

type Tab = Browser.tabs.Tab;

// How long a complete page may take until its content script listens.
const LISTEN_MS = 500;

/** Keeps every tab's toolbar button in step with what its page offers. */
export function startBackground() {
  const session = browser.storage.session;
  const local = browser.storage.local;
  // Firefox shows one SVG icon, which follows the colour scheme. Chrome shows PNG icons by size,
  // whose set the reported scheme picks.
  const png = import.meta.env.BROWSER !== "firefox";

  // The number of each tab's latest update. An update that another one overtook leaves the
  // toolbar button alone. The service worker may stop, which only empties this map.
  const generations = new Map<number, number>();
  // Resolves the wait for a tab's content script; see listeningLinks().
  const listening = new Map<number, (listens: boolean) => void>();
  // storage.session keeps feed answers while the service worker stops, until the browser closes.
  const playable = feedChecker({ storage: session });
  let dark: boolean | Promise<boolean> = png ? darkItem.getValue() : false;
  // Every open tab reports a scheme change at once; the chain redraws only after the first.
  let schemes = Promise.resolve();
  // Each step of a sign-in reads and writes several values, so the steps run one after another.
  let signInSteps: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(step: () => Promise<T>): Promise<T> => {
    const done = signInSteps.then(step);
    signInSteps = done.catch(() => {});
    return done;
  };
  inTurn(reportLostExchange).catch(() => {});

  // Connecting or disconnecting changes what every open page shows. Turning the prefetch option
  // on prepares the popups of open pages.
  tokenItem.watch(async () => {
    await dropPreviews(session).catch(() => {});
    await updateAll();
  });
  prefetchItem.watch((on) => {
    if (on) updateAll();
  });

  // A full load reports its URL while loading and then completes; only the completion counts.
  // An in-page navigation, as on YouTube, reports a URL on a page that has already completed.
  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.url) finishSignIn(tabId, change.url).catch(() => {});
    if (change.status === "complete" || (change.url && tab.status === "complete")) update(tab);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    generations.delete(tabId);
    inTurn(() => cancelSignIn(tabId)).catch(() => {});
    dropPreview(session, tabId).catch(() => {});
    dropStatus(session, tabId).catch(() => {});
  });

  browser.runtime.onMessage.addListener((message: BackgroundMessage, sender) => {
    if (message?.type === "changed") {
      // The kept answers are from before the change, and other tabs may show the same source.
      dropPreviews(session)
        .then(() => browser.tabs.get(message.tabId))
        .then(update)
        .catch(() => {});
    }
    if (message?.type === "swapped" && sender.tab?.id !== undefined) {
      browser.tabs.get(sender.tab.id).then(update).catch(() => {});
    }
    if (message?.type === "ready" && sender.tab?.id !== undefined) {
      listening.get(sender.tab.id)?.(true);
    }
    if (message?.type === "connect") {
      inTurn(() => signIn(message, sender.tab?.id)).catch(() => {});
    }
    if (message?.type === "scheme" && png) {
      schemes = schemes.then(() => setScheme(message.dark === true)).catch(() => {});
    }
  });

  // The background connects, not the options page: iOS suspends that page while the sign-in tab
  // or another app covers it.
  async function signIn({ instance, client }: { instance: string; client: string }, opener?: number) {
    // Only one sign-in waits at a time, so the tab of an earlier one closes.
    const waiting = await signInTabsItem.getValue();
    await Promise.all([dropSignIn(), connectResultItem.removeValue()]);
    if (waiting) await browser.tabs.remove(waiting.tab).catch(() => {});

    try {
      const opened = await openSignIn({ instance, tabs: browser.tabs, client });
      await connectingItem.setValue(opened.signIn);
      await signInTabsItem.setValue({ tab: opened.tabId, opener });
    } catch (error) {
      await connectResultItem.setValue(failed(error));
    }
  }

  async function finishSignIn(tabId: number, url: string) {
    const claimed = await inTurn(() => claimSignIn(url));
    if (!claimed) return;
    const { pending, opener } = claimed;
    await browser.tabs.remove(tabId).catch(() => {});

    const { instance, client } = pending;
    let result: ConnectResult;
    try {
      const token = await exchangeRedirect(pending, url);
      const previous = await instanceItem.getValue();
      await saveConnection(instance, token, client);
      result = { previous: previous === instance ? null : previous };
      if (result.previous) await dropAccess(result.previous, instance);
    } catch (error) {
      result = failed(error);
    }
    await Promise.all([exchangingItem.removeValue(), connectResultItem.setValue(result)]);
    // The options page may be closed by now, or have another id.
    await activate(opener).catch(() => browser.runtime.openOptionsPage());
  }

  // Removes the sign-in that `url` answers, so closing its tab does not cancel, and a browser that
  // reports the address twice exchanges the code once.
  async function claimSignIn(url: string) {
    const pending = await connectingItem.getValue();
    if (!pending || !isRedirect(pending, url)) return null;
    const opener = (await signInTabsItem.getValue())?.opener;
    await Promise.all([dropSignIn(), exchangingItem.setValue(true)]);
    return { pending, opener };
  }

  async function cancelSignIn(tabId: number) {
    const waiting = await signInTabsItem.getValue();
    if (waiting?.tab !== tabId) return;
    await dropSignIn();
    await connectResultItem.setValue(failed(new ConnectError("cancelled")));
    await activate(waiting.opener);
  }

  // The browser stopped the last background during an exchange. Sikio accepts a code once.
  async function reportLostExchange() {
    if (!(await exchangingItem.getValue())) return;
    await Promise.all([exchangingItem.removeValue(), connectResultItem.setValue(failed(null))]);
  }

  const dropSignIn = () =>
    Promise.all([connectingItem.removeValue(), signInTabsItem.removeValue()]);

  // A closed sign-in tab leaves another tab in front, not necessarily the options page.
  async function activate(opener: number | undefined) {
    if (opener === undefined) throw new Error("no options page known");
    await browser.tabs.update(opener, { active: true });
  }

  // The previous instance's access goes, unless both share a host pattern. Its connection stays
  // listed in that Sikio.
  async function dropAccess(previous: string, instance: string) {
    const old = hostPattern(instanceBase(previous));
    if (old === hostPattern(instanceBase(instance))) return;
    await browser.permissions.remove({ origins: [old] }).catch(() => {});
  }

  // Storage keeps an error's fields but not its class.
  function failed(error: unknown): ConnectResult {
    if (!hasCode(error)) return { error: { code: "general" } };
    const { code, retryAfter } = error;
    return { error: retryAfter ? { code, retryAfter } : { code } };
  }

  async function setScheme(next: boolean) {
    if (next === (await dark)) return;
    dark = next;
    await darkItem.setValue(next);
    // An update that starts meanwhile draws its tab itself, with the new scheme.
    const seen = new Map(generations);
    const tabs = await browser.tabs.query({});
    await redraw({
      storage: session,
      tabs: tabs.filter((tab): tab is Tab & { id: number } => tab.id !== undefined),
      show: async (tabId, status) => {
        if (generations.get(tabId) === seen.get(tabId)) await show(tabId, status);
      },
      refresh: update,
    });
  }

  async function updateAll() {
    for (const tab of await browser.tabs.query({})) update(tab);
  }

  // A tab closed or navigated during an update rejects the toolbar calls; the next update covers
  // it.
  function update(tab: Tab) {
    const tabId = tab.id;
    if (tabId === undefined) return;
    const generation = (generations.get(tabId) ?? 0) + 1;
    generations.set(tabId, generation);
    const current = () => generations.get(tabId) === generation;
    refresh(tabId, tab.url, current).catch(() => {});
  }

  async function refresh(tabId: number, url: string | undefined, current: () => boolean) {
    const { instance, token, prefetch } = await readSettings();
    // Without a connection there is nothing to add, so no page is read and no feed is fetched.
    if (!instance || !token || !url || !/^https?:/.test(url)) {
      if (current()) await show(tabId, "none");
      return;
    }

    const links = (await listeningLinks(tabId)) ?? [];
    // A newer update of the tab looks its page up itself.
    if (!current()) return;
    const api = createClient(instance, { token });
    const rejected = async (error: unknown): Promise<never> => {
      await dropRejectedToken(local, token, error);
      throw error;
    };
    // pageStatus looks up an item page; the preview reuses that answer.
    const lookups = new Map<string, Promise<LookupResult>>();
    const lookup = (page: string) => {
      let answer = lookups.get(page);
      if (!answer) {
        answer = api.lookup(page).catch(rejected);
        lookups.set(page, answer);
      }
      return answer;
    };
    const match = (feedUrls: string[], channelIds: string[]) =>
      api.match(feedUrls, channelIds).catch(rejected);

    const status = await pageStatus({ url, links, lookup, playable, match });
    if (!current()) return;
    await show(tabId, status);
    // With the prefetch option, the popup opens with the lookup the background made.
    if (prefetch && status !== "none") await prepare({ storage: session, tabId, url, lookup });
  }

  // Firefox may report a small page as complete before its content script listens. Such a page is
  // asked again once the script reports, so Sikio is not asked about it twice.
  async function listeningLinks(tabId: number) {
    let resolve: (listens: boolean) => void = () => {};
    const reported = new Promise<boolean>((done) => (resolve = done));
    listening.set(tabId, resolve);

    try {
      const links = await pageLinks(tabId);
      if (links) return links;

      // A page opened before the extension was installed has no script to wait for.
      const timer = setTimeout(() => resolve(false), LISTEN_MS);
      const listens = await reported;
      clearTimeout(timer);
      return listens ? await pageLinks(tabId) : null;
    } finally {
      if (listening.get(tabId) === resolve) listening.delete(tabId);
    }
  }

  async function show(tabId: number, status: PageStatus) {
    const shown = toolbarState(status, { png, dark: await dark });
    await Promise.all([
      browser.action.setIcon({ tabId, path: shown.icon }),
      browser.action.setTitle({ tabId, title: t(shown.title) }),
      png && keepStatus(session, tabId, status),
    ]);
  }
}
