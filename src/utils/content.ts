// SPDX-License-Identifier: AGPL-3.0-or-later

import { type PageLink, youtubeChannelPath, youtubeFeedLinks } from "./detect";
import { type BackgroundMessage, LINKS } from "./protocol";

/** The part of `browser.runtime` the content script uses. */
export interface ContentRuntime {
  onMessage: {
    addListener(
      listener: (message: unknown, sender: unknown, sendResponse: (links: PageLink[]) => void) => true | undefined | void,
    ): void;
  };
  sendMessage(message: BackgroundMessage): Promise<unknown>;
}

const TIMEOUT_MS = 10_000;

/**
 * Answers the background's request for the page's <link> attributes. The background asks on
 * every navigation instead of receiving a push on load, since an in-page navigation, as on
 * YouTube, loads no new content script. The answer goes through sendResponse, since Chrome does
 * not reliably accept a promise returned from the listener.
 *
 * YouTube keeps the loaded page's feed link in the document after an in-page navigation. Links
 * of another channel than the address names are therefore left out. The feed of a channel opened
 * that way comes from the channel's page, which `fetch` reads
 * until it names a feed.
 */
export function answerLinks(
  runtime: ContentRuntime,
  document: Pick<Document, "querySelectorAll">,
  location: Pick<Location, "href">,
  fetch: typeof globalThis.fetch,
) {
  const loaded = youtubeChannelPath(location.href);
  const channels = new Map<string, Promise<PageLink[]>>();

  const channelLinks = (path: string): Promise<PageLink[]> => {
    let links = channels.get(path);
    if (!links) {
      const page = new URL(path, location.href).href;
      links = fetch(page, { signal: AbortSignal.timeout(TIMEOUT_MS) })
        .then((response) => (response.ok ? response.text() : ""))
        .then(youtubeFeedLinks)
        .catch((): PageLink[] => [])
        .then((found) => {
          // An error or a consent page names no feed; the next request reads the page again.
          if (found.length === 0) channels.delete(path);
          return found;
        });
      channels.set(path, links);
    }
    return links;
  };

  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message !== LINKS) return;

    const current = youtubeChannelPath(location.href);
    if (current === loaded) {
      sendResponse(documentLinks(document));
    } else if (current === null || current.startsWith("/channel/")) {
      sendResponse([]);
    } else {
      channelLinks(current).then(sendResponse);
      // Keeps the channel open for the later answer.
      return true;
    }
  });
}

function documentLinks(document: Pick<Document, "querySelectorAll">): PageLink[] {
  return [...document.querySelectorAll<HTMLLinkElement>("link[href]")].map((link) => ({
    rel: link.getAttribute("rel"),
    type: link.getAttribute("type"),
    // The resolved address, so a <base> element is taken into account.
    href: link.href,
  }));
}

/** Reports that `answerLinks` listens, which the background may have asked too early. */
export function reportReady(runtime: ContentRuntime) {
  send(runtime, { type: "ready" });
}

/**
 * Reports the colour scheme to the background on load and on every change. The page's scheme
 * follows the browser's appearance setting, as the toolbar does.
 */
export function reportScheme(runtime: ContentRuntime, darkScheme: MediaQueryList) {
  const report = () => send(runtime, { type: "scheme", dark: darkScheme.matches });
  report();
  darkScheme.addEventListener("change", report);
}

/**
 * Reports each page that Turbolinks swapped in, as on media.ccc.de. The address changes before the
 * <link> elements do, so what the background read on the navigation may be the previous page's.
 */
export function reportSwaps(runtime: ContentRuntime, document: EventTarget) {
  document.addEventListener("turbolinks:load", () => send(runtime, { type: "swapped" }));
}

function send(runtime: ContentRuntime, message: BackgroundMessage) {
  try {
    runtime.sendMessage(message).catch(() => {});
  } catch {
    // A content script left over from an updated extension has no background to report to.
  }
}
