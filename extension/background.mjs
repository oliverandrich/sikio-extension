// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";
import { pageAction, pageStatus } from "./status.mjs";
import { syncSubscriptions } from "./sync.mjs";

const ext = globalThis.browser ?? globalThis.chrome;
const SYNC = "sync-subscriptions";

// Per tab: the number of its latest update, since an update that another one overtook leaves the
// page action alone. And its last lookup, which a new subscription list reuses, so it does not
// send every open item page to Sikio again. A navigation asks afresh. The event page may unload,
// which only empties this map.
const tabs = new Map();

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
    for (const entry of tabs.values()) entry.lookup = undefined;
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

ext.tabs.onRemoved.addListener((tabId) => tabs.delete(tabId));

async function updateAll() {
  for (const tab of await ext.tabs.query({})) update(tab, { cached: true });
}

// A tab closed or navigated during an update rejects the page action calls; the next update
// covers it.
function update(tab, { cached = false } = {}) {
  const entry = tabs.get(tab.id) ?? { generation: 0 };
  const generation = ++entry.generation;
  tabs.set(tab.id, entry);
  refresh(tab, entry, cached, () => entry.generation === generation).catch(() => {});
}

async function refresh(tab, entry, cached, current) {
  if (!/^https?:/.test(tab.url ?? "")) return;

  // A tab opened before the extension was installed has no content script.
  const links = await ext.tabs.sendMessage(tab.id, "links").catch(() => []);
  const stored = await ext.storage.local.get(["instance", "token", "subscriptions"]);
  const status = await pageStatus({
    url: tab.url,
    links,
    subscriptions: stored.subscriptions ?? [],
    lookup: stored.token && rememberingLookup(entry, stored, cached),
  });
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

function rememberingLookup(entry, { instance, token }, cached) {
  return async (url) => {
    if (cached && entry.lookup?.url === url) return entry.lookup.found;

    const found = await createClient(instance, { token }).lookup(url);
    entry.lookup = { url, found };
    return found;
  };
}
