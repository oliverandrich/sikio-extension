// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupCache } from "../extension/lookups.mjs";

// A lookup that records its URLs and resolves each call by hand.
function pendingLookup() {
  const calls = [];
  const lookup = (url) =>
    new Promise((resolve, reject) => calls.push({ url, resolve, reject }));
  return { lookup, calls };
}

const A = "https://e.org/a";

test("a cached lookup reuses the tab's result for the same URL only", async () => {
  const cache = lookupCache();
  const { lookup, calls } = pendingLookup();

  const first = cache.lookup(1, lookup)(A);
  calls[0].resolve("found");
  assert.equal(await first, "found");

  assert.equal(await cache.lookup(1, lookup, { cached: true })(A), "found");
  assert.equal(calls.length, 1);

  cache.lookup(1, lookup, { cached: true })("https://e.org/b");
  assert.equal(calls.length, 2);
});

// A navigation asks afresh, since the library may have changed meanwhile.
test("an uncached lookup always asks and replaces the cached one", async () => {
  const cache = lookupCache();
  const { lookup, calls } = pendingLookup();

  cache.lookup(1, lookup)(A);
  cache.lookup(1, lookup)(A);
  assert.equal(calls.length, 2);
});

test("a cached lookup during a pending one waits for it instead of asking again", async () => {
  const cache = lookupCache();
  const { lookup, calls } = pendingLookup();

  const fresh = cache.lookup(1, lookup)(A);
  const reused = cache.lookup(1, lookup, { cached: true })(A);
  calls[0].resolve("found");

  assert.deepEqual(await Promise.all([fresh, reused]), ["found", "found"]);
  assert.equal(calls.length, 1);
});

// A change from the popup makes a pending result stale.
test("a forgotten tab asks afresh, and its pending result is not reused", async () => {
  const cache = lookupCache();
  const { lookup, calls } = pendingLookup();

  cache.lookup(1, lookup)(A);
  cache.forget(1);
  calls[0].resolve("stale");

  const again = cache.lookup(1, lookup, { cached: true })(A);
  calls[1].resolve("fresh");
  assert.equal(await again, "fresh");
});

test("a failed lookup is not reused", async () => {
  const cache = lookupCache();
  const { lookup, calls } = pendingLookup();

  const failed = cache.lookup(1, lookup)(A);
  calls[0].reject(new Error("offline"));
  await assert.rejects(failed);

  cache.lookup(1, lookup, { cached: true })(A);
  assert.equal(calls.length, 2);
});

test("clear forgets every tab", async () => {
  const cache = lookupCache();
  const { lookup, calls } = pendingLookup();

  cache.lookup(1, lookup)(A);
  cache.lookup(2, lookup)(A);
  cache.clear();
  cache.lookup(1, lookup, { cached: true })(A);
  cache.lookup(2, lookup, { cached: true })(A);
  assert.equal(calls.length, 4);
});
