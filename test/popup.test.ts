// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";

// Safari focuses the first element in the tab order when the popup opens.
test("the popup opens with the focus on its page instead of a button", () => {
  const html = readFileSync(
    new URL("../src/entrypoints/popup/index.html", import.meta.url),
    "utf8",
  );
  const body = /<body[^>]*>/.exec(html)?.[0] ?? "";

  assert.match(body, /\stabindex="0"/);
  assert.match(body, /\boutline-none\b/);
});
