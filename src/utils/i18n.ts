// SPDX-License-Identifier: AGPL-3.0-or-later

// The extension's texts in the browser's language, from public/_locales. English is the fallback.

import { browser } from "#imports";
import type en from "../../public/_locales/en/messages.json";

export type MessageKey = keyof typeof en;

/** Returns a text; `values` replace its `$1`, `$2` and so on. */
export function t(key: MessageKey, ...values: string[]): string {
  // WXT types one overload per key, and a union of keys matches none of them.
  const i18n = browser.i18n as { getMessage(key: string, values: string[]): string };
  return i18n.getMessage(key, values);
}

/** Fills in the texts that `data-i18n` and `data-i18n-label` name in the page. */
export function translatePage() {
  document.documentElement.lang = t("language");
  for (const node of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    node.textContent = t(node.dataset.i18n as MessageKey);
  }
  for (const node of document.querySelectorAll<HTMLElement>("[data-i18n-label]")) {
    const label = t(node.dataset.i18nLabel as MessageKey);
    node.title = label;
    node.setAttribute("aria-label", label);
  }
}
