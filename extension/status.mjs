// SPDX-License-Identifier: AGPL-3.0-or-later

import { detect } from "./detect.mjs";

// The logo is in colour only where there is something to add.
const ON = "icons/sikio.svg";
const OFF = "icons/sikio-off.svg";
// Sikio's match takes at most this many values per list.
const MATCH_LIMIT = 50;

const TOOLBAR = {
  none: { title: "Nothing to add to Sikio here", icon: OFF },
  available: { title: "Add to Sikio", icon: ON },
  subscribed: { title: "You subscribe to this in Sikio", icon: OFF },
  in_library: { title: "This is in your Sikio library", icon: OFF },
};

/**
 * Returns `none`, `available`, `subscribed` or `in_library` for a page. Only a detected item page
 * goes to `lookup`, and only when the extension is connected. An item the library lacks is
 * available, even on a subscribed source's page. Without an item from the lookup, `playable`
 * drops feeds without anything to play. Only the remaining sources go to `match`, Sikio's
 * `POST /api/v1/subscriptions/match`. A failed lookup or match leaves the page available.
 */
export async function pageStatus({ url, links, lookup, playable, match }) {
  const detected = detect(url, links);

  if (detected.item && lookup) {
    try {
      const { item } = (await lookup(url)) ?? {};
      if (item) return item.place ? "in_library" : "available";
    } catch {
      // A failed lookup leaves the page's sources.
    }
  }

  const { sources } = playable ? await keepPlayable(detected, url, playable) : detected;
  if (sources.length === 0) return detected.item ? "available" : "none";
  return (await subscribed(sources, match)) ? "subscribed" : "available";
}

async function subscribed(sources, match) {
  const feedUrls = sources.map((s) => s.feedUrl).filter(Boolean).slice(0, MATCH_LIMIT);
  const channelIds = sources.map((s) => s.channelId).filter(Boolean).slice(0, MATCH_LIMIT);
  if (!match || feedUrls.length + channelIds.length === 0) return false;

  try {
    const found = await match(feedUrls, channelIds);
    return found.feed_urls.length + found.channel_ids.length > 0;
  } catch {
    return false;
  }
}

/** Returns `detected` without the feed sources whose feed `playable` rejects for `pageUrl`. */
export async function keepPlayable(detected, pageUrl, playable) {
  const keeps = await Promise.all(
    detected.sources.map((s) => s.kind !== "feed" || playable(s.feedUrl, pageUrl)),
  );
  return { ...detected, sources: detected.sources.filter((_, i) => keeps[i]) };
}

/** Returns the toolbar button's icon and title for a page state. */
export function toolbarState(status) {
  return TOOLBAR[status] ?? TOOLBAR.none;
}
