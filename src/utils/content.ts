// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PageLink } from "./detect";
import { type BackgroundMessage, LINKS } from "./protocol";

/** The part of `browser.runtime` the content script uses. */
export interface ContentRuntime {
  onMessage: {
    addListener(
      listener: (message: unknown, sender: unknown, sendResponse: (links: PageLink[]) => void) => void,
    ): void;
  };
  sendMessage(message: BackgroundMessage): Promise<unknown>;
}

/**
 * Answers the background's request for the page's <link> attributes. The background asks on
 * every navigation instead of receiving a push on load, since an in-page navigation, as on
 * YouTube, loads no new content script. The answer goes through sendResponse, since Chrome does
 * not reliably accept a promise returned from the listener.
 */
export function answerLinks(runtime: ContentRuntime, document: Pick<Document, "querySelectorAll">) {
  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message !== LINKS) return;

    const links = [...document.querySelectorAll<HTMLLinkElement>("link[href]")].map((link) => ({
      rel: link.getAttribute("rel"),
      type: link.getAttribute("type"),
      // The resolved address, so a <base> element is taken into account.
      href: link.href,
    }));
    sendResponse(links);
  });
}

/**
 * Reports the colour scheme to the background on load and on every change. The page's scheme
 * follows the browser's appearance setting, as the toolbar does.
 */
export function reportScheme(runtime: ContentRuntime, darkScheme: MediaQueryList) {
  const report = () => {
    try {
      runtime.sendMessage({ type: "scheme", dark: darkScheme.matches }).catch(() => {});
    } catch {
      // A content script left over from an updated extension has no background to report to.
    }
  };
  report();
  darkScheme.addEventListener("change", report);
}
