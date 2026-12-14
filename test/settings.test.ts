// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { readSettings, saveConnection } from "@/utils/settings";

beforeEach(() => {
  fakeBrowser.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Separate calls let a reader pair the new instance with the old token, which would send that
// token to the new host.
describe("connection", () => {
  test("saving writes the instance, the token and the client's name in one call", async () => {
    const set = vi.spyOn(fakeBrowser.storage.local, "set");
    await saveConnection("https://b.example.org/", "tb", "Firefox on mac");

    assert.equal(set.mock.calls.length, 1);
    assert.deepEqual(set.mock.calls[0]?.[0], {
      instance: "https://b.example.org/",
      token: "tb",
      client: "Firefox on mac",
    });
  });

  test("reading takes instance, token, client name and prefetch from one call", async () => {
    await fakeBrowser.storage.local.set({
      instance: "https://a.example.org/",
      token: "ta",
      client: "Firefox on mac",
    });
    const get = vi.spyOn(fakeBrowser.storage.local, "get");

    assert.deepEqual(await readSettings(), {
      instance: "https://a.example.org/",
      token: "ta",
      client: "Firefox on mac",
      prefetch: false,
    });
    assert.equal(get.mock.calls.length, 1);
  });
});
