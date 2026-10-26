// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";
import { ext, pageLinks } from "./ext.mjs";
import { feedChecker } from "./feeds.mjs";
import { lookupCache } from "./lookups.mjs";
import { pageStatus, toolbarState } from "./status.mjs";
import { syncSubscriptions } from "./sync.mjs";

const SYNC = "sync-subscriptions";

// The number of each tab's latest update. An update that another one overtook leaves the
// toolbar button alone. The event page may unload, which only empties this map and the cache.
const generations = new Map();
const lookups = lookupCache();
// storage.session keeps feed answers while the event page unloads, until the browser closes.
const playable = feedChecker({ storage: ext.storage.session });

// The subscription list changes in Sikio as well, so it is fetched again every 15 minutes.
function start() {
  ext.alarms.create(SYNC, { periodInMinutes: 15 });
  syncSubscriptions(ext.storage.local);
}

ext.runtime.onInstalled.addListener(start);
ext.runtime.onStartup.addListener(start);
ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC) syncSubscriptions(ext.storage.local);
});

ext.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("token" in changes) {
    lookups.clear();
    syncSubscriptions(ext.storage.local);
  }

  // Firefox reports a write of an equal value as a change too.
  const list = changes.subscriptions;
  if (list && JSON.stringify(list.oldValue) !== JSON.stringify(list.newValue)) updateAll();
});

// A full load reports its URL while loading and then completes; only the completion counts. An
// in-page navigation, as on YouTube, reports a URL on a page that has already completed.
ext.tabs.onUpdated.addListener((_tabId, change, tab) => {
  if (change.status === "complete" || (change.url && tab.status === "complete")) update(tab);
});

ext.tabs.onRemoved.addListener((tabId) => {
  generations.delete(tabId);
  lookups.forget(tabId);
});

// The popup added or subscribed in a tab. Its cached lookup is stale, and after a subscription
// the list is too.
ext.runtime.onMessage.addListener((message) => {
  if (message?.type !== "changed") return undefined;

  lookups.forget(message.tabId);
  ext.tabs.get(message.tabId).then((tab) => update(tab), () => {});
  return message.subscribed ? syncSubscriptions(ext.storage.local) : undefined;
});

// A new subscription list leaves item places unchanged, so open tabs reuse their lookups.
async function updateAll() {
  for (const tab of await ext.tabs.query({})) update(tab, { cached: true });
}

// A tab closed or navigated during an update rejects the toolbar calls; the next update covers
// it.
function update(tab, { cached = false } = {}) {
  const generation = (generations.get(tab.id) ?? 0) + 1;
  generations.set(tab.id, generation);
  const current = () => generations.get(tab.id) === generation;
  refresh(tab, cached, current).catch(() => {});
}

async function refresh(tab, cached, current) {
  const { instance, token, subscriptions = [] } = await ext.storage.local.get([
    "instance",
    "token",
    "subscriptions",
  ]);
  // Without a connection there is nothing to add, so no page is read and no feed is fetched.
  if (!token || !/^https?:/.test(tab.url ?? "")) {
    if (current()) await show(tab.id, "none");
    return;
  }

  const links = await pageLinks(tab.id);
  const lookup = lookups.lookup(tab.id, (url) => createClient(instance, { token }).lookup(url), {
    cached,
  });
  const status = await pageStatus({ url: tab.url, links, subscriptions, lookup, playable });
  if (current()) await show(tab.id, status);
}

async function show(tabId, status) {
  const shown = toolbarState(status);
  await Promise.all([
    ext.action.setIcon({ tabId, path: shown.icon }),
    ext.action.setTitle({ tabId, title: shown.title }),
  ]);
}
