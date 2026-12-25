// SPDX-License-Identifier: AGPL-3.0-or-later

import { isEmpty, type LookupResult } from "./api";
import { type MessageKey, t } from "./i18n";

export type Action = "inbox" | "queue";

const KINDS: Record<string, MessageKey> = {
  podcast: "kindPodcast",
  youtube: "kindYoutube",
  peertube: "kindPeertube",
  mediathek: "kindMediathek",
  djangotv: "kindDjangotv",
  ccc: "kindCcc",
};

const PLACES: Record<string, MessageKey> = {
  queue: "placeQueue",
  inbox: "placeInbox",
  heard: "placeHeard",
  all: "placeAll",
};

/**
 * Returns the text for an item's place, null for a place the library lacks, and the actions it
 * offers. Adding to the inbox leaves a known item where it is, so only the queue moves it.
 */
export function placeState(place: string | null | undefined): {
  place: string | null;
  actions: Action[];
} {
  const actions: Action[] = !place
    ? ["inbox", "queue"]
    : place === "queue"
      ? []
      : ["queue"];
  const name = place ? PLACES[place] : undefined;
  return { place: name ? t(name) : null, actions };
}

/** Where dates are written; the browser's language and zone unless a test names them. */
interface DateFormat {
  locale?: string;
  timeZone?: string;
}

/** Returns `m:ss`, or `h:mm:ss` from one hour, as Sikio's lists show a runtime. */
function clock(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/** Returns an item's date and runtime, joined by a dot; either may be missing. */
export function itemMeta(
  published: string | null | undefined,
  duration: number | null | undefined,
  { locale, timeZone }: DateFormat = {},
): string {
  const date = published ? new Date(published) : null;
  const parts = [
    date && !Number.isNaN(date.getTime())
      ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(date)
      : "",
    duration ? clock(duration) : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

/**
 * Returns what the popup shows for a `POST /api/v1/lookup` result: the sources with their state,
 * the item with its place, and `empty`. Pictures are paths for `Client.picture`, so they load
 * through Sikio and no publisher sees the request.
 */
export function popupModel({ sources = [], item = null }: LookupResult, format: DateFormat = {}) {
  return {
    sources: sources.map((s) => {
      const kind = KINDS[s.kind];
      return {
        feedUrl: s.feed_url,
        title: s.title || s.feed_url,
        podcast: s.kind === "podcast",
        kind: kind ? t(kind) : s.kind,
        picture: s.picture_url ?? null,
        subscribed: s.subscribed,
      };
    }),
    item: item && {
      title: item.title,
      source: item.source,
      picture: item.picture_url ?? null,
      meta: itemMeta(item.published, item.duration, format),
      ...placeState(item.place),
    },
    empty: isEmpty({ sources, item }),
  };
}
