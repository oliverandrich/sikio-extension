// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, test } from "node:test";
import { toolbarState } from "../extension/toolbar.mjs";
import { browserManifest, mergePatch } from "../scripts/manifests.mjs";
import manifest from "../extension/manifest.json" with { type: "json" };
import { iconPaths } from "./fakes.mjs";

// Firefox needs a fixed id for identity.launchWebAuthFlow. Sikio accepts only the redirect URI
// derived from it.
test("the manifest is MV3 with a fixed Firefox id", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.browser_specific_settings.gecko.id, /@/);
});

// RFC 7396: an object merges, null removes a key, anything else replaces.
describe("mergePatch", () => {
  test("merges objects, removes null keys and replaces other values", () => {
    const target = { a: { b: 1, c: 2 }, list: [1, 2], keep: true };
    const patch = { a: { b: null, d: 3 }, list: [3] };
    assert.deepEqual(mergePatch(target, patch), { a: { c: 2, d: 3 }, list: [3], keep: true });
    assert.deepEqual(target.a, { b: 1, c: 2 });
  });
});

describe("browserManifest", () => {
  // Chrome and Safari run the background as a service worker and ignore Firefox's settings.
  for (const browser of ["chrome", "safari"]) {
    test(`${browser} runs the background as a module service worker`, async () => {
      const built = await browserManifest(browser);
      assert.deepEqual(built.background, { service_worker: "background.mjs", type: "module" });
      assert.equal(built.browser_specific_settings, undefined);
    });

    // Both show only PNG icons. The toolbar button starts as the background shows it on a light
    // toolbar without a page.
    test(`${browser} names the light PNG icons`, async () => {
      const built = await browserManifest(browser);
      assert.deepEqual(built.icons, toolbarState("available", { png: true }).icon);
      assert.deepEqual(built.action, {
        ...manifest.action,
        default_icon: toolbarState("none", { png: true }).icon,
      });
    });
  }

  test("firefox keeps the manifest as it is", async () => {
    assert.deepEqual(await browserManifest("firefox"), manifest);
  });

  test("every file a manifest names exists", async () => {
    for (const browser of ["firefox", "chrome", "safari"]) {
      const built = await browserManifest(browser);
      const files = [
        ...iconPaths(built.icons),
        ...iconPaths(built.action.default_icon),
        built.action.default_popup,
        built.options_ui.page,
        ...(built.background.scripts ?? [built.background.service_worker]),
        ...built.content_scripts.flatMap((script) => script.js),
      ];
      for (const file of files) {
        assert.ok(existsSync(new URL(`../extension/${file}`, import.meta.url)), `${browser}: ${file}`);
      }
    }
  });
});
