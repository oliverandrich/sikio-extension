// SPDX-License-Identifier: AGPL-3.0-or-later

import { browser, defineContentScript } from "#imports";
import { answerLinks, reportScheme } from "@/utils/content";

export default defineContentScript({
  matches: ["http://*/*", "https://*/*"],
  runAt: "document_idle",
  main() {
    const runtime = browser.runtime;
    answerLinks(runtime, document, location, (...args) => fetch(...args));
    // Firefox's SVG toolbar icon follows the colour scheme itself.
    if (import.meta.env.BROWSER !== "firefox") {
      reportScheme(runtime, matchMedia("(prefers-color-scheme: dark)"));
    }
  },
});
