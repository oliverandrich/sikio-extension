// SPDX-License-Identifier: AGPL-3.0-or-later

import { detect, state } from "./detect.mjs";

// The logo is in colour only where there is something to add.
const ON = "icons/sikio.svg";
const OFF = "icons/sikio-off.svg";

const TOOLBAR = {
  none: { title: "Nothing to add to Sikio here", icon: OFF },
  available: { title: "Add to Sikio", icon: ON },
  subscribed: { title: "You subscribe to this in Sikio", icon: OFF },
  in_library: { title: "This is in your Sikio library", icon: OFF },
};

/**
 * Returns `none`, `available`, `subscribed` or `in_library` for a page. Only a detected item page
 * goes to `lookup`, and only when the extension is connected. An item the library lacks is
 * available, even on a subscribed source's page. Without an item from the lookup, sources match
 * the subscriptions locally. `playable` then drops feeds without anything to play, and runs only
 * where the page would otherwise be available.
 */
export async function pageStatus({ url, links, subscriptions, lookup, playable }) {
  const detected = detect(url, links);

  if (detected.item && lookup) {
    try {
      const { item } = (await lookup(url)) ?? {};
      if (item) return item.place ? "in_library" : "available";
    } catch {
      // A failed lookup leaves the local state.
    }
  }

  // An item or another source keeps the page available whatever its feeds play.
  const local = state(detected, subscriptions);
  const feedsOnly = !detected.item && detected.sources.every((s) => s.kind === "feed");
  if (local !== "available" || !playable || !feedsOnly) return local;
  return state(await keepPlayable(detected, url, playable), subscriptions);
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
