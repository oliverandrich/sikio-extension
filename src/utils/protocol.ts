// SPDX-License-Identifier: AGPL-3.0-or-later

// Messages between the extension's contexts.

/** The background asks a tab's content script for the page's <link> attributes. */
export const LINKS = "links";

/** Sent to the background through runtime.sendMessage. */
export type BackgroundMessage =
  // The popup added or subscribed in a tab, so its state changed.
  | { type: "changed"; tabId: number }
  // A content script reports the colour scheme.
  | { type: "scheme"; dark: boolean }
  // A content script answers from now on.
  | { type: "ready" }
  // A content script reports a page that the site swapped in without a load.
  | { type: "swapped" }
  // The options page connects to `instance`, whose access the person has granted.
  | { type: "connect"; instance: string; client: string };
