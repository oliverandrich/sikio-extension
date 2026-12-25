// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("the Safari app", () => {
  test("carries the extension's version", () => {
    const { version } = JSON.parse(read("package.json"));
    const project = read("safari/Sikio.xcodeproj/project.xcproj");
    const versions = [...project.matchAll(/"MARKETING_VERSION": "([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(versions, [version]);
  });

  test("has a German text for each of its texts", () => {
    const { strings } = JSON.parse(read("safari/App/Localizable.xcstrings"));
    const source = read("safari/App/ContentView.swift");
    const used = [...source.matchAll(/(?:Text|Button)\("([^"]+)"\)/g)].map((m) => m[1] ?? "");
    assert.deepEqual([...new Set(used)].sort(), Object.keys(strings).sort());
    for (const text of used) assert.ok(strings[text].localizations.de.stringUnit.value, text);
  });
});
