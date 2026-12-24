// SPDX-License-Identifier: AGPL-3.0-or-later

import { browser } from "#imports";
import type { PageLink } from "./detect";
import { LINKS } from "./protocol";

/**
 * Returns the tab's <link> attributes, or null for a tab without a content script, such as one
 * opened before the extension was installed or reloaded. Safari answers such a message with
 * undefined, where Firefox and Chrome reject it.
 */
export async function pageLinks(tabId: number): Promise<PageLink[] | null> {
  const links = await browser.tabs
    .sendMessage<string, PageLink[] | undefined>(tabId, LINKS)
    .catch(() => undefined);
  return links ?? null;
}
