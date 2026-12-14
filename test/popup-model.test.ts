// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "vitest";
import type { LookupSource } from "@/utils/api";
import { popupModel } from "@/utils/popup-model";

const source = (more: Partial<LookupSource> = {}): LookupSource => ({
  feed_url: "https://e.org/feed",
  kind: "podcast",
  title: "Show",
  icon_url: "https://img.e.org/a.jpg",
  subscribed: false,
  ...more,
});

const shownItem = (place: string | null) =>
  popupModel({ item: { title: "Ep", source: "Show", place } }).item ?? assert.fail("no item");

test("sources carry their feed, title, kind name and state", () => {
  const model = popupModel({ sources: [source(), source({ kind: "youtube", subscribed: true })] });

  assert.deepEqual(model.sources, [
    { feedUrl: "https://e.org/feed", title: "Show", kind: "Podcast", subscribed: false },
    { feedUrl: "https://e.org/feed", title: "Show", kind: "YouTube channel", subscribed: true },
  ]);
  assert.equal(model.item, null);
  assert.equal(model.empty, false);
});

test("a source without a title shows its feed address", () => {
  const [shown] = popupModel({ sources: [source({ title: "" })] }).sources;
  assert.equal(shown?.title, "https://e.org/feed");
});

test("an item names its place, or none while the library lacks it", () => {
  assert.deepEqual(shownItem(null), {
    title: "Ep",
    source: "Show",
    place: null,
    actions: ["inbox", "queue"],
  });
  assert.equal(shownItem("queue").place, "In your queue");
  assert.equal(shownItem("inbox").place, "In your inbox");
  assert.equal(shownItem("heard").place, "Heard");
  assert.equal(shownItem("all").place, "In your library");
});

test("a page without sources or item is empty", () => {
  assert.equal(popupModel({ sources: [], item: null }).empty, true);
});

// Adding to the inbox leaves an item's place as it is, so only the queue moves a known item.
test("an item offers the inbox and the queue, the queue alone, or nothing once queued", () => {
  assert.deepEqual(shownItem(null).actions, ["inbox", "queue"]);
  assert.deepEqual(shownItem("inbox").actions, ["queue"]);
  assert.deepEqual(shownItem("heard").actions, ["queue"]);
  assert.deepEqual(shownItem("all").actions, ["queue"]);
  assert.deepEqual(shownItem("queue").actions, []);
});
