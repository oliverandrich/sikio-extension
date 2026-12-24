// SPDX-License-Identifier: AGPL-3.0-or-later

// Text for the options page and the popup.

import { hasCode } from "./errors";

const MESSAGES: Record<string, string> = {
  invalid_instance: "Enter the https address of your Sikio, such as https://sikio.example.org.",
  unreachable: "Sikio cannot be reached. Check the address and your connection.",
  timeout: "Sikio did not respond in time. Try again.",
  invalid_token: "This browser is no longer connected. Connect it again in the options.",
  platform_off: "An administrator switched this platform off in Sikio.",
  not_found: "Sikio found nothing to add on this page.",
  invalid_grant: "The sign-in expired. Connect again.",
  access_denied: "The connection was declined in Sikio.",
  invalid_request: "Sikio refused the request from this browser.",
  cancelled: "The sign-in tab was closed before connecting.",
  state_mismatch: "The sign-in did not match this request. Connect again.",
};

const GENERAL = "Something went wrong in Sikio. Try again later.";

/**
 * Returns the name Sikio lists for this browser, such as "Firefox on mac". Only Firefox
 * reports its name; a Safari build is known by its `target`. Other Chromium browsers run Chrome's
 * build, so it stays "Browser".
 */
export function clientLabel(
  browserInfo: { name?: string } | undefined,
  platformInfo: { os?: string } | undefined,
  target?: string,
): string {
  const browser = browserInfo?.name ?? (target === "safari" ? "Safari" : "Browser");
  return platformInfo?.os ? `${browser} on ${platformInfo.os}` : browser;
}

/** Returns a sentence for an `ApiError`, a `ConnectError` or any other failure. */
export function errorMessage(error: unknown): string {
  if (!hasCode(error)) return GENERAL;
  if (error.code === "rate_limited") {
    const wait = error.retryAfter ? ` Wait ${error.retryAfter} seconds.` : "";
    return `Too many requests to Sikio.${wait}`;
  }

  return MESSAGES[error.code] ?? GENERAL;
}
