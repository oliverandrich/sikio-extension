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

// Chrome and Safari show PNG toolbar icons, which cannot follow the colour scheme. The page's
// scheme follows the browser's appearance setting, as the toolbar does. Firefox's SVG icon
// follows it itself.
const runtime = (globalThis.browser ?? globalThis.chrome).runtime;
if (typeof runtime.getManifest().action.default_icon !== "string") {
  const darkScheme = matchMedia("(prefers-color-scheme: dark)");
  const reportScheme = () => {
    try {
      runtime.sendMessage({ type: "scheme", dark: darkScheme.matches }).catch(() => {});
    } catch {
      // A content script left over from an updated extension has no background to report to.
    }
  };
  reportScheme();
  darkScheme.addEventListener("change", reportScheme);
}
