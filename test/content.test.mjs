// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../extension/content.js", import.meta.url), "utf8");

// Runs content.js with `chrome` only, as Chrome provides it, and returns its message listener.
function contentListener(links) {
  let listener;
  const chrome = { runtime: { onMessage: { addListener: (fn) => (listener = fn) } } };
  const document = { querySelectorAll: () => links };
  vm.runInNewContext(source, { chrome, document });
  return listener;
}

const link = (attributes, href) => ({ getAttribute: (name) => attributes[name] ?? null, href });

// Chrome does not reliably accept a promise returned from an onMessage listener.
test("answers links through sendResponse", () => {
  const listener = contentListener([
    link({ rel: "alternate", type: "application/rss+xml" }, "https://example.org/feed"),
  ]);
  const answers = [];

  // structuredClone moves the answer out of the vm realm, so deepEqual compares plain values.
  listener("links", {}, (answer) => answers.push(structuredClone(answer)));

  assert.deepEqual(answers, [
    [{ rel: "alternate", type: "application/rss+xml", href: "https://example.org/feed" }],
  ]);
});

test("ignores other messages", () => {
  const listener = contentListener([]);
  const answers = [];

  listener({ type: "changed" }, {}, (answer) => answers.push(answer));

  assert.deepEqual(answers, []);
});
