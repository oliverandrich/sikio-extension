// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dropPreview, prepare, preview } from "../extension/previews.mjs";

const PAGE = "https://e.org/ep";
const ANSWER = { sources: [], item: { title: "Ep", place: null } };
const MINUTE_MS = 60 * 1000;

// A storage.session over a plain object, with its onChanged event.
function fakeSession() {
  const values = {};
  const listeners = new Set();
  const emit = (changes) => {
    for (const listener of listeners) listener(changes, "session");
  };

  return {
    values,
    storage: {
      get: async (key) => (key in values ? { [key]: values[key] } : {}),
      set: async (more) => {
        Object.assign(values, more);
        emit(Object.fromEntries(Object.entries(more).map(([k, v]) => [k, { newValue: v }])));
      },
      remove: async (key) => {
        delete values[key];
        emit({ [key]: {} });
      },
    },
    onChanged: {
      addListener: (listener) => listeners.add(listener),
      removeListener: (listener) => listeners.delete(listener),
    },
  };
}

// A lookup that answers when the test calls `answer` or `fail`.
function heldLookup() {
  let answer;
  let fail;
  const lookup = () =>
    new Promise((resolve, reject) => {
      answer = resolve;
      fail = reject;
    });
  return { lookup, answer: (value) => answer(value), fail: (error) => fail(error) };
}

describe("previews", () => {
  test("a prepared answer is returned for its tab and page", async () => {
    const session = fakeSession();
    await prepare({ storage: session.storage, tabId: 1, url: PAGE, lookup: async () => ANSWER });

    const ask = (tabId, url) => preview({ ...session, tabId, url });
    assert.deepEqual(await ask(1, PAGE), ANSWER);
    assert.equal(await ask(2, PAGE), null);
    assert.equal(await ask(1, `${PAGE}/2`), null);
  });

  test("a running lookup is awaited", async () => {
    const session = fakeSession();
    const held = heldLookup();
    const preparing = prepare({ storage: session.storage, tabId: 1, url: PAGE, ...held });
    await Promise.resolve();

    const waiting = preview({ ...session, tabId: 1, url: PAGE });
    held.answer(ANSWER);
    await preparing;
    assert.deepEqual(await waiting, ANSWER);
  });

  test("a failed lookup ends the wait without an answer", async () => {
    const session = fakeSession();
    const held = heldLookup();
    const preparing = prepare({ storage: session.storage, tabId: 1, url: PAGE, ...held });
    await Promise.resolve();

    const waiting = preview({ ...session, tabId: 1, url: PAGE });
    held.fail(new Error("unreachable"));
    await preparing;
    assert.equal(await waiting, null);
  });

  // A refresh of the same page replaces the running lookup; the popup waits for the new one.
  test("a newer lookup of the same page is awaited, and an older answer is not kept", async () => {
    const session = fakeSession();
    const older = heldLookup();
    const newer = heldLookup();
    const first = prepare({ storage: session.storage, tabId: 1, url: PAGE, ...older });
    await Promise.resolve();
    const waiting = preview({ ...session, tabId: 1, url: PAGE });
    const second = prepare({ storage: session.storage, tabId: 1, url: PAGE, ...newer });
    await Promise.resolve();

    older.answer({ sources: [], item: null });
    await first;
    newer.answer(ANSWER);
    await second;
    assert.deepEqual(await waiting, ANSWER);
    assert.deepEqual(session.values["preview:1"].answer, ANSWER);
  });

  test("a closed tab leaves nothing to wait for", async () => {
    const session = fakeSession();
    const held = heldLookup();
    prepare({ storage: session.storage, tabId: 1, url: PAGE, ...held });
    await Promise.resolve();

    const waiting = preview({ ...session, tabId: 1, url: PAGE });
    await dropPreview(session.storage, 1);
    assert.equal(await waiting, null);
  });

  // An event page that unloaded during the lookup leaves its entry running for good.
  test("a lookup that started too long ago is given up", async () => {
    const session = fakeSession();
    let now = 0;
    prepare({ storage: session.storage, tabId: 1, url: PAGE, ...heldLookup(), now: () => now });
    await Promise.resolve();

    now = MINUTE_MS;
    assert.equal(await preview({ ...session, tabId: 1, url: PAGE, now: () => now }), null);
  });

  // The account may change its library in Sikio meanwhile.
  test("an answer older than five minutes is not used", async () => {
    const session = fakeSession();
    let now = 0;
    const lookup = async () => ANSWER;
    await prepare({ storage: session.storage, tabId: 1, url: PAGE, lookup, now: () => now });

    now = 5 * MINUTE_MS - 1;
    assert.deepEqual(await preview({ ...session, tabId: 1, url: PAGE, now: () => now }), ANSWER);
    now = 5 * MINUTE_MS + 1;
    assert.equal(await preview({ ...session, tabId: 1, url: PAGE, now: () => now }), null);
  });
});
