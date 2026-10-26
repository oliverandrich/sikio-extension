// SPDX-License-Identifier: AGPL-3.0-or-later

// The background asks on every navigation instead of receiving a push on load, since an in-page
// navigation, as on YouTube, loads no new content script. Content scripts load no modules, so
// detection stays in the background. The answer goes through sendResponse, since Chrome does not
// reliably accept a promise returned from the listener.
(globalThis.browser ?? globalThis.chrome).runtime.onMessage.addListener(
  (message, _sender, sendResponse) => {
    if (message !== "links") return;

    const links = [...document.querySelectorAll("link[href]")].map((link) => ({
      rel: link.getAttribute("rel"),
      type: link.getAttribute("type"),
      // The resolved address, so a <base> element is taken into account.
      href: link.href,
    }));
    sendResponse(links);
  },
);
