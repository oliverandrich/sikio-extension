// SPDX-License-Identifier: AGPL-3.0-or-later

// fake-browser implements no i18n, so tests read the English catalogue.

import { fakeBrowser } from "wxt/testing/fake-browser";
import en from "../public/_locales/en/messages.json";

const catalogue: Record<string, { message: string }> = en;

fakeBrowser.i18n.getMessage = ((key: string, substitutions: string | string[] = []) =>
  (catalogue[key]?.message ?? "").replace(
    /\$(\d)/g,
    (_, n) => [substitutions].flat()[Number(n) - 1] ?? "",
  )) as typeof fakeBrowser.i18n.getMessage;
