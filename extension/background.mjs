// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";
import { dropRejectedToken } from "./connect.mjs";
import { ext, pageLinks } from "./ext.mjs";
import { feedChecker } from "./feeds.mjs";
import { pageStatus, toolbarState } from "./status.mjs";

// The number of each tab's latest update. An update that another one overtook leaves the
// toolbar button alone. The event page may unload, which only empties this map.
const generations = new Map();
// storage.session keeps feed answers while the event page unloads, until the browser closes.
const playable = feedChecker({ storage: ext.storage.session });

// Connecting or disconnecting changes what every open page shows.
ext.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "token" in changes) updateAll();
});

// A full load reports its URL while loading and then completes; only the completion counts. An
// in-page navigation, as on YouTube, reports a URL on a page that has already completed.
ext.tabs.onUpdated.addListener((_tabId, change, tab) => {
  if (change.status === "complete" || (change.url && tab.status === "complete")) update(tab);
});

ext.tabs.onRemoved.addListener((tabId) => generations.delete(tabId));

// The popup added or subscribed in a tab, so its state changed.
ext.runtime.onMessage.addListener((message) => {
  if (message?.type === "changed") ext.tabs.get(message.tabId).then(update, () => {});
});

async function updateAll() {
  for (const tab of await ext.tabs.query({})) update(tab);
}

// A tab closed or navigated during an update rejects the toolbar calls; the next update covers
// it.
function update(tab) {
  const generation = (generations.get(tab.id) ?? 0) + 1;
  generations.set(tab.id, generation);
  const current = () => generations.get(tab.id) === generation;
  refresh(tab, current).catch(() => {});
}

async function refresh(tab, current) {
  const { instance, token } = await ext.storage.local.get(["instance", "token"]);
  // Without a connection there is nothing to add, so no page is read and no feed is fetched.
  if (!token || !/^https?:/.test(tab.url ?? "")) {
    if (current()) await show(tab.id, "none");
    return;
  }

  const links = await pageLinks(tab.id);
  const api = createClient(instance, { token });
  const rejected = async (error) => {
    await dropRejectedToken(ext.storage.local, token, error);
    throw error;
  };
  const lookup = (url) => api.lookup(url).catch(rejected);
  const match = (feedUrls, channelIds) => api.match(feedUrls, channelIds).catch(rejected);

  const status = await pageStatus({ url: tab.url, links, lookup, playable, match });
  if (current()) await show(tab.id, status);
}

async function show(tabId, status) {
  const shown = toolbarState(status);
  await Promise.all([
    ext.action.setIcon({ tabId, path: shown.icon }),
    ext.action.setTitle({ tabId, title: shown.title }),
  ]);
}
