// SPDX-License-Identifier: AGPL-3.0-or-later

// Text for the options page and the popup.

import { hasCode } from "./errors";
import { type MessageKey, t } from "./i18n";

const MESSAGES: Record<string, MessageKey> = {
  invalid_instance: "invalidInstance",
  unreachable: "unreachable",
  timeout: "timeout",
  invalid_token: "invalidToken",
  platform_off: "platformOff",
  not_found: "notFound",
  invalid_grant: "invalidGrant",
  access_denied: "accessDenied",
  invalid_request: "invalidRequest",
  cancelled: "cancelled",
  state_mismatch: "stateMismatch",
};

/** The names of `runtime.getPlatformInfo().os`. */
const SYSTEMS: Record<string, string> = {
  mac: "macOS",
  ios: "iOS",
  win: "Windows",
  linux: "Linux",
  android: "Android",
  cros: "ChromeOS",
};

/**
 * Returns the name Sikio lists for this browser, such as "Firefox on macOS". Only Firefox
 * reports its name; a Safari build is known by its `target`. Other Chromium browsers run Chrome's
 * build, so it stays "Browser".
 */
export function clientLabel(
  browserInfo: { name?: string } | undefined,
  platformInfo: { os?: string } | undefined,
  target?: string,
): string {
  const browser = browserInfo?.name ?? (target === "safari" ? "Safari" : "Browser");
  const os = platformInfo?.os;
  return os ? t("clientLabel", browser, SYSTEMS[os] ?? os) : browser;
}

/** Returns a sentence for an `ApiError`, a `ConnectError` or any other failure. */
export function errorMessage(error: unknown): string {
  if (!hasCode(error)) return t("general");
  if (error.code === "rate_limited") {
    return error.retryAfter
      ? t("rateLimitedWait", String(error.retryAfter))
      : t("rateLimited");
  }

  return t(MESSAGES[error.code] ?? "general");
}
