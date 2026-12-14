// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, test } from "vitest";
import type { PageStatus } from "@/utils/status";
import { dropStatus, keepStatus, redraw, toolbarState } from "@/utils/toolbar";
import { fakeStorage, iconPaths } from "./fakes";

describe("toolbarState", () => {
  // Grey means nothing here; a check marks what Sikio already holds.
  test("a page shows the grey logo, the logo, or the logo with a check", () => {
    assert.equal(toolbarState("none").icon, "icons/sikio-off.svg");
    assert.equal(toolbarState("available").icon, "icons/sikio.svg");
    assert.equal(toolbarState("subscribed").icon, "icons/sikio-in.svg");
    assert.equal(toolbarState("in_library").icon, "icons/sikio-in.svg");
  });

  // Chrome and Safari show only PNG, which cannot follow the colour scheme.
  test("PNG icons come in every toolbar size from the scheme's set", () => {
    const sizes = (scheme: string, name: string) => ({
      16: `icons/${scheme}/${name}-16.png`,
      32: `icons/${scheme}/${name}-32.png`,
      48: `icons/${scheme}/${name}-48.png`,
      128: `icons/${scheme}/${name}-128.png`,
    });
    assert.deepEqual(toolbarState("available", { png: true }).icon, sizes("light", "sikio"));
    assert.deepEqual(toolbarState("none", { png: true, dark: true }).icon, sizes("dark", "sikio-off"));
  });

  test("the dark scheme leaves SVG icons as they are", () => {
    assert.equal(toolbarState("available", { dark: true }).icon, "icons/sikio.svg");
  });

  test("every icon exists", () => {
    for (const status of ["none", "available", "subscribed"] as const) {
      for (const options of [{}, { png: true }, { png: true, dark: true }]) {
        const { icon } = toolbarState(status, options);
        for (const file of iconPaths(icon)) {
          assert.ok(existsSync(new URL(`../public/${file}`, import.meta.url)), file);
        }
      }
    }
  });

  test("every state has its own title", () => {
    const states: PageStatus[] = ["none", "available", "subscribed", "in_library"];
    assert.equal(new Set(states.map((s) => toolbarState(s).title)).size, states.length);
  });
});

describe("redraw", () => {
  // A scheme change only swaps the icon set, so a tab with a kept status sends no request.
  test("shows each tab's kept status and refreshes only tabs without one", async () => {
    const storage = fakeStorage();
    await keepStatus(storage, 1, "available");
    await keepStatus(storage, 2, "none");
    const shown: [number, PageStatus][] = [];
    const refreshed: number[] = [];

    await redraw({
      storage,
      tabs: [{ id: 1 }, { id: 2 }, { id: 3 }],
      show: async (tabId, status) => {
        shown.push([tabId, status]);
      },
      refresh: (tab) => refreshed.push(tab.id),
    });

    assert.deepEqual(shown, [
      [1, "available"],
      [2, "none"],
    ]);
    assert.deepEqual(refreshed, [3]);
  });

  test("a dropped status refreshes its tab", async () => {
    const storage = fakeStorage();
    await keepStatus(storage, 1, "subscribed");
    await dropStatus(storage, 1);
    const refreshed: number[] = [];

    await redraw({
      storage,
      tabs: [{ id: 1 }],
      show: async () => {},
      refresh: (tab) => refreshed.push(tab.id),
    });

    assert.deepEqual(refreshed, [1]);
    assert.deepEqual(storage.values, {});
  });
});
