// SPDX-License-Identifier: AGPL-3.0-or-later

import { detect, state } from "./detect.mjs";

const ACTIONS = {
  available: { title: "Add to Sikio", icon: "icons/available.svg" },
  subscribed: { title: "You subscribe to this in Sikio", icon: "icons/known.svg" },
  in_library: { title: "This is in your Sikio library", icon: "icons/known.svg" },
};

/**
 * Returns `none`, `available`, `subscribed` or `in_library` for a page. Sources match the
 * subscriptions locally. Only a detected item page goes to `lookup`, and only when the
 * extension is connected. A failed lookup leaves the local state.
 */
export async function pageStatus({ url, links, subscriptions, lookup }) {
  const detected = detect(url, links);
  const local = state(detected, subscriptions);
  if (!detected.item || !lookup) return local;

  try {
    return (await lookup(url))?.item?.place ? "in_library" : local;
  } catch {
    return local;
  }
}

/** Returns the page action's title and icon for a state, or null to hide it. */
export function pageAction(status) {
  return ACTIONS[status] ?? null;
}
