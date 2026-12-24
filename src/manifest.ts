// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UserManifest } from "wxt";
import { toolbarState } from "./utils/toolbar";

/**
 * Returns the manifest keys beyond what WXT derives from the entrypoints. Firefox shows SVG icons,
 * which follow the colour scheme. Safari and Chrome show PNG icons, and their toolbar button starts
 * as the background shows it on a light toolbar without a page.
 */
export function manifest(browser: string): UserManifest {
  const firefox = browser === "firefox";
  const icon = (status: "none" | "available") => toolbarState(status, { png: !firefox }).icon;

  return {
    name: "Sikio",
    description:
      "Subscribe to the page's podcast or channel in Sikio, or add its episode or video.",
    permissions: ["storage"],
    optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
    icons: firefox ? { 48: "icons/sikio.svg", 96: "icons/sikio.svg" } : icon("available"),
    action: { default_title: "Sikio", default_icon: icon("none") },
    ...(firefox && {
      browser_specific_settings: {
        gecko: {
          id: "sikio-extension@andrich.me",
          strict_min_version: "140.0",
          data_collection_permissions: { required: ["browsingActivity"] },
        },
        gecko_android: { strict_min_version: "142.0" },
      },
    }),
    ...(browser === "safari" && {
      // Safari has URL.parse(), which reads every address, from 18.0.
      browser_specific_settings: { safari: { strict_min_version: "18.0" } },
    }),
  } as UserManifest;
}
