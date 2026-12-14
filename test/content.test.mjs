// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../extension/content.js", import.meta.url), "utf8");

// Chrome's manifest names PNG icons by size, Firefox's one SVG.
const PNG_ICON = { 16: "icons/light/sikio-off-16.png" };

// Runs content.js with `chrome` only, as Chrome provides it. Returns its message listener, the
// messages it sent and a function that switches the colour scheme.
function runContent(links = [], { dark = false, icon = PNG_ICON, sendMessage } = {}) {
  let listener;
  const sent = [];
  const chrome = {
    runtime: {
      getManifest: () => ({ action: { default_icon: icon } }),
      onMessage: { addListener: (fn) => (listener = fn) },
      sendMessage: sendMessage ?? (async (message) => sent.push(structuredClone(message))),
    },
  };
  const document = { querySelectorAll: () => links };
  const scheme = new EventTarget();
  scheme.matches = dark;
  const matchMedia = (query) => (query === "(prefers-color-scheme: dark)" ? scheme : null);
  vm.runInNewContext(source, { chrome, document, matchMedia });

  const switchScheme = (to) => {
    scheme.matches = to;
    scheme.dispatchEvent(new Event("change"));
  };
  return { listener, sent, switchScheme };
}

const link = (attributes, href) => ({ getAttribute: (name) => attributes[name] ?? null, href });

// Chrome does not reliably accept a promise returned from an onMessage listener.
test("answers links through sendResponse", () => {
  const { listener } = runContent([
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
  const { listener } = runContent();
  const answers = [];

  listener({ type: "changed" }, {}, (answer) => answers.push(answer));

  assert.deepEqual(answers, []);
});

// PNG toolbar icons cannot follow the colour scheme, so the background picks their set.
test("reports the colour scheme on load and on every change", () => {
  const { sent, switchScheme } = runContent([], { dark: true });
  switchScheme(false);

  assert.deepEqual(sent, [
    { type: "scheme", dark: true },
    { type: "scheme", dark: false },
  ]);
});

// A content script left over from an updated extension throws on sendMessage.
test("a failed scheme report throws nothing", () => {
  runContent([], {
    sendMessage: () => {
      throw new Error("Extension context invalidated.");
    },
  });
});

// Firefox's SVG icon follows the colour scheme itself.
test("reports no colour scheme with an SVG icon", () => {
  const { sent, switchScheme } = runContent([], { icon: "icons/sikio-off.svg" });
  switchScheme(true);

  assert.deepEqual(sent, []);
});
