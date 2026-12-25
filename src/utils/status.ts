// SPDX-License-Identifier: AGPL-3.0-or-later

import { isEmpty, type Lookup, type Match } from "./api";
import { type Detected, detect, type PageLink, type Source } from "./detect";
import type { Playable } from "./feeds";

export type PageStatus = "none" | "available" | "subscribed" | "in_library";

// Sikio's match takes at most this many values per list.
const MATCH_LIMIT = 50;

/**
 * Returns `none`, `available`, `subscribed` or `in_library` for a page. Only a detected item page
 * goes to `lookup`, and only when the extension is connected. An item the library lacks is
 * available, even on a subscribed source's page. Without an item from the lookup, `playable`
 * drops feeds without anything to play. An item page Sikio finds nothing on offers no item; Sikio
 * also answers so for a page it could not read. Only the remaining sources go to `match`, Sikio's
 * `POST /api/v1/subscriptions/match`. A failed request to Sikio leaves the page available.
 */
export async function pageStatus({
  url,
  links,
  lookup,
  playable,
  match,
}: {
  url: string;
  links: PageLink[];
  lookup?: Lookup;
  playable?: Playable;
  match?: Match;
}): Promise<PageStatus> {
  const detected = detect(url, links);
  let offersItem = detected.item !== null;

  if (detected.item && lookup) {
    try {
      const answer = await lookup(url);
      if (answer.item) return answer.item.place ? "in_library" : "available";
      offersItem = !isEmpty(answer);
    } catch {
      // A failed lookup leaves the page's sources.
    }
  }

  const { sources } = playable ? await keepPlayable(detected, url, playable) : detected;
  if (sources.length === 0) return offersItem ? "available" : "none";
  return (await subscribed(sources, match)) ? "subscribed" : "available";
}

async function subscribed(
  sources: Source[],
  match: Match | undefined,
): Promise<boolean> {
  const feedUrls = sources.flatMap((s) => ("feedUrl" in s ? [s.feedUrl] : [])).slice(0, MATCH_LIMIT);
  const channelIds = sources
    .flatMap((s) => (s.kind === "youtube" ? [s.channelId] : []))
    .slice(0, MATCH_LIMIT);
  if (!match || feedUrls.length + channelIds.length === 0) return false;

  try {
    const found = await match(feedUrls, channelIds);
    return found.feed_urls.length + found.channel_ids.length > 0;
  } catch {
    return false;
  }
}

/** Returns `detected` without the feed sources whose feed `playable` rejects for `pageUrl`. */
export async function keepPlayable(
  detected: Detected,
  pageUrl: string,
  playable: Playable,
): Promise<Detected> {
  const keeps = await Promise.all(
    detected.sources.map((s) => s.kind !== "feed" || playable(s.feedUrl, pageUrl)),
  );
  return { ...detected, sources: detected.sources.filter((_, i) => keeps[i]) };
}
