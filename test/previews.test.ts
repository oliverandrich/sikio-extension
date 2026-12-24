// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test, vi } from "vitest";
import type { LookupResult } from "@/utils/api";
import { dropPreview, prepare, preview, type StorageChanged } from "@/utils/previews";
import type { StorageArea } from "@/utils/storage-area";

type Listener = Parameters<StorageChanged["addListener"]>[0];
type Changes = Parameters<Listener>[0];

const PAGE = "https://e.org/ep";
const ANSWER: LookupResult = { sources: [], item: { title: "Ep", place: null } };
const MINUTE_MS = 60 * 1000;

// A storage.session over a plain object, with its onChanged event.
function fakeSession() {
  const values: Record<string, Record<string, unknown>> = {};
  const listeners = new Set<Listener>();
  const emit = (changes: Changes) => {
    for (const listener of listeners) listener(changes, "session");
  };

  return {
    values,
    storage: {
      // The modules read and remove one key at a time.
      get: async (key: string) => (key in values ? { [key]: values[key] } : {}),
      set: async (more: Record<string, unknown>) => {
        Object.assign(values, more);
        emit(Object.fromEntries(Object.entries(more).map(([k, v]) => [k, { newValue: v }])));
      },
      remove: async (key: string) => {
        delete values[key];
        emit({ [key]: {} });
      },
    } satisfies StorageArea,
    onChanged: {
      addListener: (listener) => {
        listeners.add(listener);
      },
      removeListener: (listener) => {
        listeners.delete(listener);
      },
    } satisfies StorageChanged,
  };
}

// A lookup that answers when the test calls `answer` or `fail`.
function heldLookup() {
  let answer: (value: LookupResult) => void = () => {};
  let fail: (error: Error) => void = () => {};
  const lookup = () =>
    new Promise<LookupResult>((resolve, reject) => {
      answer = resolve;
      fail = reject;
    });
  return {
    lookup,
    answer: (value: LookupResult) => answer(value),
    fail: (error: Error) => fail(error),
  };
}

describe("previews", () => {
  test("a prepared answer is returned for its tab and page", async () => {
    const session = fakeSession();
    await prepare({ storage: session.storage, tabId: 1, url: PAGE, lookup: async () => ANSWER });

    const ask = (tabId: number, url: string) => preview({ ...session, tabId, url });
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
    assert.deepEqual(session.values["preview:1"]?.answer, ANSWER);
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
    const timer = vi.spyOn(globalThis, "setTimeout");
    try {
      assert.equal(await preview({ ...session, tabId: 1, url: PAGE, now: () => now }), null);
      // A negative delay makes Node warn and wait one millisecond.
      assert.equal(timer.mock.calls.length, 0);
    } finally {
      timer.mockRestore();
    }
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
