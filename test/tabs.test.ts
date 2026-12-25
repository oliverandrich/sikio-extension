// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { afterEach, describe, test, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { pageLinks } from "@/utils/tabs";

afterEach(() => {
  vi.restoreAllMocks();
});

const answer = (reply: () => Promise<unknown>) =>
  vi.spyOn(fakeBrowser.tabs, "sendMessage").mockImplementation(reply as never);

describe("pageLinks", () => {
  test("returns the links the content script sends", async () => {
    const links = [{ rel: "alternate", type: "application/rss+xml", href: "https://e.org/feed" }];
    answer(async () => links);
    assert.deepEqual(await pageLinks(1), links);
  });

  test("a tab without a content script has no answer in any browser", async () => {
    answer(() => Promise.reject(new Error("Receiving end does not exist.")));
    assert.equal(await pageLinks(1), null);
    // Safari resolves instead of rejecting.
    answer(async () => undefined);
    assert.equal(await pageLinks(1), null);
  });
});
