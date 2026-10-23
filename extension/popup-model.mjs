// SPDX-License-Identifier: AGPL-3.0-or-later

const KINDS = {
  podcast: "Podcast",
  youtube: "YouTube channel",
  peertube: "PeerTube channel",
  mediathek: "Mediathek series",
};

const PLACES = {
  queue: "In your queue",
  inbox: "In your inbox",
  heard: "Heard",
  all: "In your library",
};

/**
 * Returns the text for an item's place, null for a place the library lacks, and the actions it
 * offers. Adding to the inbox leaves a known item where it is, so only the queue moves it.
 */
export function placeState(place) {
  const actions = !place ? ["inbox", "queue"] : place === "queue" ? [] : ["queue"];
  return { place: PLACES[place] ?? null, actions };
}

/**
 * Returns what the popup shows for a `POST /api/v1/lookup` result: the sources with their state,
 * the item with its place, and `empty`. Artwork stays out, so no third-party server sees the
 * request.
 */
export function popupModel({ sources = [], item = null }) {
  return {
    sources: sources.map((s) => ({
      feedUrl: s.feed_url,
      title: s.title || s.feed_url,
      kind: KINDS[s.kind] ?? s.kind,
      subscribed: s.subscribed,
    })),
    item: item && { title: item.title, source: item.source, ...placeState(item.place) },
    empty: sources.length === 0 && !item,
  };
}
