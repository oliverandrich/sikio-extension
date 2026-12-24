// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "vitest";
import { manifest } from "@/manifest";
import { t } from "@/utils/i18n";

type Catalogue = Record<string, { message: string }>;

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const catalogue = (locale: string): Catalogue =>
  JSON.parse(read(`public/_locales/${locale}/messages.json`));
const en = catalogue("en");
const de = catalogue("de");

describe("catalogues", () => {
  test("German has every English text and no other", () => {
    assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort());
  });

  test("no text is empty and both languages use the same values", () => {
    const values = (text = "") => [...text.matchAll(/\$\d/g)].map(String).sort();
    for (const [key, { message }] of Object.entries(en)) {
      assert.ok(message && de[key]?.message, key);
      assert.deepEqual(values(de[key]?.message), values(message), key);
    }
  });

  test("the pages name only known texts and hold none themselves", () => {
    for (const page of ["popup", "options"]) {
      const html = read(`src/entrypoints/${page}/index.html`);
      const keys = [...html.matchAll(/data-i18n(?:-label)?="([^"]*)"/g)].map((m) => m[1] ?? "");
      assert.ok(keys.length > 0, page);
      for (const key of keys) assert.ok(key in en, `${page}: ${key}`);

      const body = html.slice(html.indexOf("<body")).replace(/<!--[\s\S]*?-->/g, "");
      const text = body.replace(/<[^>]*>/g, "").trim();
      assert.equal(text, "sikio", page);
    }
  });

  test("the manifest takes its description from the catalogue", () => {
    for (const browser of ["safari", "firefox", "chrome"]) {
      const { default_locale, description } = manifest(browser);
      assert.equal(default_locale, "en");
      const key = description?.match(/^__MSG_(\w+)__$/)?.[1] ?? "";
      assert.ok(key in en, browser);
      // Chrome refuses a longer description.
      for (const texts of [en, de]) assert.ok((texts[key]?.message.length ?? 999) <= 132);
    }
  });
});

test("t() fills in values", () => {
  assert.equal(t("rateLimitedWait", "30"), "Too many requests to Sikio. Wait 30 seconds.");
});
