// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";
import { dropRejectedToken } from "./connect.mjs";
import { ext, pageLinks } from "./ext.mjs";
import { feedChecker } from "./feeds.mjs";
import { dropPreview, prepare } from "./previews.mjs";
import { pageStatus } from "./status.mjs";
import { dropStatus, keepStatus, redraw, toolbarState } from "./toolbar.mjs";

// The number of each tab's latest update. An update that another one overtook leaves the
// toolbar button alone. The event page may unload, which only empties this map.
const generations = new Map();
// storage.session keeps feed answers while the event page unloads, until the browser closes.
const playable = feedChecker({ storage: ext.storage.session });
// Firefox's manifest names one SVG icon, which follows the colour scheme. Chrome's and Safari's
// name PNG icons by size, whose set the reported scheme picks.
const png = typeof ext.runtime.getManifest().action.default_icon !== "string";
// storage.local keeps the scheme across browser starts, so the first icons after a start match
// it before any page reports it.
let dark = png ? ext.storage.local.get("dark").then((kept) => kept.dark === true) : false;
// Every open tab reports a scheme change at once; the chain redraws only after the first.
let schemes = Promise.resolve();

// Connecting or disconnecting changes what every open page shows. Turning the prefetch option
// on prepares the popups of open pages.
ext.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("token" in changes || changes.prefetch?.newValue === true) updateAll();
});

// A full load reports its URL while loading and then completes; only the completion counts. An
// in-page navigation, as on YouTube, reports a URL on a page that has already completed.
ext.tabs.onUpdated.addListener((_tabId, change, tab) => {
  if (change.status === "complete" || (change.url && tab.status === "complete")) update(tab);
});

ext.tabs.onRemoved.addListener((tabId) => {
  generations.delete(tabId);
  dropPreview(ext.storage.session, tabId).catch(() => {});
  dropStatus(ext.storage.session, tabId).catch(() => {});
});

// The popup added or subscribed in a tab, so its state changed. A content script reports the
// colour scheme.
ext.runtime.onMessage.addListener((message) => {
  if (message?.type === "changed") ext.tabs.get(message.tabId).then(update, () => {});
  if (message?.type === "scheme" && png) {
    schemes = schemes.then(() => setScheme(message.dark === true)).catch(() => {});
  }
});

async function setScheme(next) {
  if (next === (await dark)) return;
  dark = next;
  await ext.storage.local.set({ dark });
  // An update that starts meanwhile draws its tab itself, with the new scheme.
  const seen = new Map(generations);
  await redraw({
    storage: ext.storage.session,
    tabs: await ext.tabs.query({}),
    show: async (tabId, status) => {
      if (generations.get(tabId) === seen.get(tabId)) await show(tabId, status);
    },
    refresh: update,
  });
}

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
  const { instance, token, prefetch } = await ext.storage.local.get([
    "instance",
    "token",
    "prefetch",
  ]);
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
  // pageStatus looks up an item page; the preview reuses that answer.
  const lookups = new Map();
  const lookup = (url) => {
    if (!lookups.has(url)) lookups.set(url, api.lookup(url).catch(rejected));
    return lookups.get(url);
  };
  const match = (feedUrls, channelIds) => api.match(feedUrls, channelIds).catch(rejected);

  const status = await pageStatus({ url: tab.url, links, lookup, playable, match });
  if (!current()) return;
  await show(tab.id, status);
  // With the prefetch option, the popup opens with the lookup the background made.
  if (prefetch && status !== "none") {
    await prepare({ storage: ext.storage.session, tabId: tab.id, url: tab.url, lookup });
  }
}

async function show(tabId, status) {
  const shown = toolbarState(status, { png, dark: await dark });
  await Promise.all([
    ext.action.setIcon({ tabId, path: shown.icon }),
    ext.action.setTitle({ tabId, title: shown.title }),
    png && keepStatus(ext.storage.session, tabId, status),
  ]);
}
