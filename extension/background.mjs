// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";
import { ext, pageLinks } from "./ext.mjs";
import { lookupCache } from "./lookups.mjs";
import { pageAction, pageStatus } from "./status.mjs";
import { syncSubscriptions } from "./sync.mjs";

const SYNC = "sync-subscriptions";

// The number of each tab's latest update. An update that another one overtook leaves the page
// action alone. The event page may unload, which only empties this map and the cache.
const generations = new Map();
const lookups = lookupCache();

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

// A tab closed or navigated during an update rejects the page action calls; the next update
// covers it.
function update(tab, { cached = false } = {}) {
  const generation = (generations.get(tab.id) ?? 0) + 1;
  generations.set(tab.id, generation);
  const current = () => generations.get(tab.id) === generation;
  refresh(tab, cached, current).catch(() => {});
}

async function refresh(tab, cached, current) {
  if (!/^https?:/.test(tab.url ?? "")) return;

  const links = await pageLinks(tab.id);
  const { instance, token, subscriptions = [] } = await ext.storage.local.get([
    "instance",
    "token",
    "subscriptions",
  ]);
  const lookup =
    token &&
    lookups.lookup(tab.id, (url) => createClient(instance, { token }).lookup(url), { cached });
  const status = await pageStatus({ url: tab.url, links, subscriptions, lookup });
  if (!current()) return;

  const action = pageAction(status);
  if (!action) {
    await ext.pageAction.hide(tab.id);
    return;
  }

  await Promise.all([
    ext.pageAction.setIcon({ tabId: tab.id, path: action.icon }),
    ext.pageAction.setTitle({ tabId: tab.id, title: action.title }),
    ext.pageAction.show(tab.id),
  ]);
}
