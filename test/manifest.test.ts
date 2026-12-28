// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, test } from "vitest";
import { manifest } from "@/manifest";
import { toolbarState } from "@/utils/toolbar";
import { iconPaths } from "./fakes";

describe("manifest", () => {
  // Connecting reads the tab's address through the host permission for Sikio.
  test("no browser asks for the identity permission", () => {
    for (const browser of ["safari", "firefox", "chrome"]) {
      assert.deepEqual(manifest(browser).permissions, ["storage"], browser);
    }
  });

  test("firefox has a fixed id and SVG icons, which follow the colour scheme", () => {
    const firefox = manifest("firefox");
    assert.equal(firefox.browser_specific_settings?.gecko?.id, "sikio-extension@andrich.me");
    assert.equal(firefox.action?.default_icon, "icons/sikio-off.svg");
  });

  test("firefox's policy leaves http feeds as they are", () => {
    const policy = manifest("firefox").content_security_policy as { extension_pages: string };
    assert.equal(policy.extension_pages, "script-src 'self'");
    for (const browser of ["safari", "chrome"]) {
      assert.equal(manifest(browser).content_security_policy, undefined, browser);
    }
  });

  // The toolbar button starts as the background shows it on a light toolbar without a page.
  test("chrome has no Firefox settings and names the light PNG icons", () => {
    const chrome = manifest("chrome");
    assert.equal(chrome.browser_specific_settings, undefined);
    assert.deepEqual(chrome.icons, toolbarState("available", { png: true }).icon);
    assert.deepEqual(chrome.action?.default_icon, toolbarState("none", { png: true }).icon);
  });

  // Chrome grants the content script's hosts to that script only. Without its own access, the
  // background sees no tab's address, and the toolbar button and the popup show nothing.
  test("chrome gets access to websites at install, the others ask for Sikio's address", () => {
    const chrome = manifest("chrome");
    assert.deepEqual(chrome.host_permissions, ["http://*/*", "https://*/*"]);
    assert.equal(chrome.optional_host_permissions, undefined);

    for (const browser of ["safari", "firefox"]) {
      const { host_permissions, optional_host_permissions } = manifest(browser);
      assert.equal(host_permissions, undefined, browser);
      assert.ok(optional_host_permissions?.includes("https://*/*"), browser);
    }
  });

  // Safari has URL.parse(), which reads every address, from 18.0.
  test("safari names its minimum version and the light PNG icons", () => {
    const safari = manifest("safari");
    assert.deepEqual(safari.browser_specific_settings, { safari: { strict_min_version: "18.0" } });
    assert.deepEqual(safari.icons, toolbarState("available", { png: true }).icon);
    assert.deepEqual(safari.action?.default_icon, toolbarState("none", { png: true }).icon);
  });

  test("every icon a manifest names exists", () => {
    for (const browser of ["safari", "firefox", "chrome"]) {
      const { icons = {}, action } = manifest(browser);
      for (const file of [...iconPaths(icons), ...iconPaths(action?.default_icon ?? {})]) {
        assert.ok(existsSync(new URL(`../public/${file}`, import.meta.url)), `${browser}: ${file}`);
      }
    }
  });
});
