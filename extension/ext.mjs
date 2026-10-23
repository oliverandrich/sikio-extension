// SPDX-License-Identifier: AGPL-3.0-or-later

// Shared by the background, the options page and the popup.

// Chrome offers the same promise-based APIs under `chrome`.
export const ext = globalThis.browser ?? globalThis.chrome;

/** Returns the tab's <link> attributes. A tab opened before installation has no content script. */
export function pageLinks(tabId) {
  return ext.tabs.sendMessage(tabId, "links").catch(() => []);
}

/** Shows `text` in the page's `#status` line, marked as an error when `isError` is set. */
export function report(text, isError = false) {
  const status = document.getElementById("status");
  status.textContent = text;
  status.classList.toggle("error", isError);
}
