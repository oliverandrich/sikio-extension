// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "vitest";
import type { LookupSource } from "@/utils/api";
import { itemMeta, popupModel } from "@/utils/popup-model";

const source = (more: Partial<LookupSource> = {}): LookupSource => ({
  feed_url: "https://e.org/feed",
  kind: "podcast",
  title: "Show",
  icon_url: "https://img.e.org/a.jpg",
  picture_url: "/api/v1/pictures/a",
  subscribed: false,
  ...more,
});

const shownItem = (place: string | null) =>
  popupModel({ item: { title: "Ep", source: "Show", place } }).item ?? assert.fail("no item");

test("sources carry their feed, title, kind name and state", () => {
  const model = popupModel({ sources: [source(), source({ kind: "youtube", subscribed: true })] });

  assert.deepEqual(model.sources, [
    {
      feedUrl: "https://e.org/feed",
      title: "Show",
      podcast: true,
      kind: "Podcast",
      picture: "/api/v1/pictures/a",
      subscribed: false,
    },
    {
      feedUrl: "https://e.org/feed",
      title: "Show",
      podcast: false,
      kind: "YouTube channel",
      picture: "/api/v1/pictures/a",
      subscribed: true,
    },
  ]);
  assert.equal(model.item, null);
  assert.equal(model.empty, false);
});

test("every kind of source Sikio names has a text", () => {
  for (const kind of ["podcast", "youtube", "peertube", "mediathek", "djangotv", "ccc"]) {
    const [shown] = popupModel({ sources: [source({ kind })] }).sources;
    assert.ok(shown?.kind && shown.kind !== kind, kind);
  }
});

test("a source without a title shows its feed address", () => {
  const [shown] = popupModel({ sources: [source({ title: "" })] }).sources;
  assert.equal(shown?.title, "https://e.org/feed");
});

test("an item names its place, or none while the library lacks it", () => {
  assert.deepEqual(shownItem(null), {
    title: "Ep",
    source: "Show",
    picture: null,
    meta: "",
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

const US = { locale: "en-US", timeZone: "UTC" };

test("an item shows its picture and its date and runtime", () => {
  const { item } = popupModel(
    {
      item: {
        title: "Ep",
        picture_url: "/api/v1/pictures/b",
        published: "2026-09-18T09:00:00+00:00",
        duration: 3723,
        place: null,
      },
    },
    US,
  );
  assert.equal(item?.picture, "/api/v1/pictures/b");
  assert.equal(item?.meta, "Sep 18, 2026 · 1:02:03");
});

// As in Sikio's lists: m:ss, or h:mm:ss from one hour.
test("the runtime is a clock", () => {
  assert.equal(itemMeta(null, 59, US), "0:59");
  assert.equal(itemMeta(null, 754, US), "12:34");
  assert.equal(itemMeta(null, 3600, US), "1:00:00");
});

test("a missing or unreadable date or runtime is left out", () => {
  assert.equal(itemMeta("2026-09-18T09:00:00+00:00", null, US), "Sep 18, 2026");
  assert.equal(itemMeta("yesterday", 0, US), "");
  assert.equal(itemMeta(undefined, undefined, US), "");
});
