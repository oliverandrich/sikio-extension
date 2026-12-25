// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Browser, browser } from "#imports";
import { createClient, type LookupResult } from "./api";
import { dropRejectedToken } from "./connect";
import { feedChecker } from "./feeds";
import { t } from "./i18n";
import { dropPreview, dropPreviews, prepare } from "./previews";
import type { BackgroundMessage } from "./protocol";
import { darkItem, prefetchItem, readSettings, tokenItem } from "./settings";
import { type PageStatus, pageStatus } from "./status";
import { pageLinks } from "./tabs";
import { dropStatus, keepStatus, redraw, toolbarState } from "./toolbar";

type Tab = Browser.tabs.Tab;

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
  // storage.session keeps feed answers while the service worker stops, until the browser closes.
  const playable = feedChecker({ storage: session });
  let dark: boolean | Promise<boolean> = png ? darkItem.getValue() : false;
  // Every open tab reports a scheme change at once; the chain redraws only after the first.
  let schemes = Promise.resolve();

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
  browser.tabs.onUpdated.addListener((_tabId, change, tab) => {
    if (change.status === "complete" || (change.url && tab.status === "complete")) update(tab);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    generations.delete(tabId);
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
    if (message?.type === "scheme" && png) {
      schemes = schemes.then(() => setScheme(message.dark === true)).catch(() => {});
    }
  });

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

    const links = (await pageLinks(tabId)) ?? [];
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

  async function show(tabId: number, status: PageStatus) {
    const shown = toolbarState(status, { png, dark: await dark });
    await Promise.all([
      browser.action.setIcon({ tabId, path: shown.icon }),
      browser.action.setTitle({ tabId, title: t(shown.title) }),
      png && keepStatus(session, tabId, status),
    ]);
  }
}
