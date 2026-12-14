// SPDX-License-Identifier: AGPL-3.0-or-later

import { browser } from "#imports";
import type { PageLink } from "./detect";
import { LINKS } from "./protocol";

/** Returns the tab's <link> attributes. A tab opened before installation has no content script. */
export function pageLinks(tabId: number): Promise<PageLink[]> {
  return browser.tabs.sendMessage<string, PageLink[]>(tabId, LINKS).catch(() => []);
}
