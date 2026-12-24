// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test, vi } from "vitest";
import type { LookupResult } from "@/utils/api";
import { dropPreview, keepAnswer, prepare, preview, replaces, type StorageChanged } from "@/utils/previews";
import type { StorageArea } from "@/utils/storage-area";

type Listener = Parameters<StorageChanged["addListener"]>[0];
type Changes = Parameters<Listener>[0];

const PAGE = "https://e.org/ep";
const ANSWER: LookupResult = { sources: [], item: { title: "Ep", place: null } };
const FRESH = { answer: ANSWER, fresh: true };
const STALE = { answer: ANSWER, fresh: false };
const MINUTE_MS = 60 * 1000;
// Lets a started lookup reach the storage.
const started = () => new Promise((resolve) => setTimeout(resolve));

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

// Sikio answers with nothing for a page it could not read in time.
test("an empty answer replaces only an empty one", () => {
  const empty: LookupResult = { sources: [], item: null };
  const added: LookupResult = { sources: [], item: { title: "Ep", place: "queue" } };
  assert.equal(replaces(empty, ANSWER), false);
  assert.equal(replaces(empty, empty), true);
  assert.equal(replaces(ANSWER, empty), true);
  assert.equal(replaces(added, ANSWER), true);
});

describe("previews", () => {
  test("a prepared answer is returned for its tab and page", async () => {
    const session = fakeSession();
    await prepare({ storage: session.storage, tabId: 1, url: PAGE, lookup: async () => ANSWER });

    const ask = (tabId: number, url: string) => preview({ ...session, tabId, url });
    assert.deepEqual(await ask(1, PAGE), FRESH);
    assert.equal(await ask(2, PAGE), null);
    assert.equal(await ask(1, `${PAGE}/2`), null);
  });

  test("a running lookup is awaited", async () => {
    const session = fakeSession();
    const held = heldLookup();
    const preparing = prepare({ storage: session.storage, tabId: 1, url: PAGE, ...held });
    await started();

    const waiting = preview({ ...session, tabId: 1, url: PAGE });
    held.answer(ANSWER);
    await preparing;
    assert.deepEqual(await waiting, FRESH);
  });

  test("a failed lookup ends the wait without an answer", async () => {
    const session = fakeSession();
    const held = heldLookup();
    const preparing = prepare({ storage: session.storage, tabId: 1, url: PAGE, ...held });
    await started();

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
    await started();
    const waiting = preview({ ...session, tabId: 1, url: PAGE });
    const second = prepare({ storage: session.storage, tabId: 1, url: PAGE, ...newer });
    await started();

    older.answer({ sources: [], item: null });
    await first;
    newer.answer(ANSWER);
    await second;
    assert.deepEqual(await waiting, FRESH);
    assert.deepEqual(session.values["preview:1"]?.answer, ANSWER);
  });

  test("a closed tab leaves nothing to wait for", async () => {
    const session = fakeSession();
    const held = heldLookup();
    prepare({ storage: session.storage, tabId: 1, url: PAGE, ...held });
    await started();

    const waiting = preview({ ...session, tabId: 1, url: PAGE });
    await dropPreview(session.storage, 1);
    assert.equal(await waiting, null);
  });

  // An event page that unloaded during the lookup leaves its entry running for good.
  test("a lookup that started too long ago is given up", async () => {
    const session = fakeSession();
    let now = 0;
    prepare({ storage: session.storage, tabId: 1, url: PAGE, ...heldLookup(), now: () => now });
    await started();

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

  // The account may change its library in Sikio meanwhile, so the popup looks an older answer up
  // again while it shows it.
  test("an answer older than five minutes is stale", async () => {
    const session = fakeSession();
    let now = 0;
    const lookup = async () => ANSWER;
    await prepare({ storage: session.storage, tabId: 1, url: PAGE, lookup, now: () => now });

    now = 5 * MINUTE_MS - 1;
    assert.deepEqual(await preview({ ...session, tabId: 1, url: PAGE, now: () => now }), FRESH);
    now = 5 * MINUTE_MS + 1;
    assert.deepEqual(await preview({ ...session, tabId: 1, url: PAGE, now: () => now }), STALE);
  });

  test("the page's last answer stays, as stale, while the page is looked up again", async () => {
    const session = fakeSession();
    const kept = { storage: session.storage, tabId: 1 };
    await prepare({ ...kept, url: PAGE, lookup: async () => ANSWER });
    prepare({ ...kept, url: PAGE, ...heldLookup() });
    await started();
    assert.deepEqual(await preview({ ...session, tabId: 1, url: PAGE }), STALE);

    prepare({ ...kept, url: `${PAGE}/2`, ...heldLookup() });
    await started();
    assert.equal(session.values["preview:1"]?.answer, undefined);
  });

  // With `running`, the popup waits for the background's lookup instead of sending its own.
  test("a running lookup is awaited despite an earlier answer", async () => {
    const session = fakeSession();
    const kept = { storage: session.storage, tabId: 1, url: PAGE };
    const ask = () => preview({ ...session, tabId: 1, url: PAGE, running: true });
    const newer: LookupResult = { sources: [], item: { title: "Ep", place: "queue" } };
    await prepare({ ...kept, lookup: async () => ANSWER });
    const held = heldLookup();
    const preparing = prepare({ ...kept, ...held });
    await started();

    const waiting = ask();
    held.answer(newer);
    await preparing;
    assert.deepEqual(await waiting, { answer: newer, fresh: true });
  });

  test("a failed or empty lookup leaves the page's last answer, as stale", async () => {
    const lookups = [
      () => Promise.reject(new Error("unreachable")),
      async (): Promise<LookupResult> => ({ sources: [], item: null }),
    ];
    for (const lookup of lookups) {
      const session = fakeSession();
      const kept = { storage: session.storage, tabId: 1, url: PAGE };
      await prepare({ ...kept, lookup: async () => ANSWER });
      await prepare({ ...kept, lookup });
      assert.deepEqual(await preview({ ...session, tabId: 1, url: PAGE }), STALE);
      const running = await preview({ ...session, tabId: 1, url: PAGE, running: true });
      assert.equal(running, null);
    }
  });

  test("an empty answer is never fresh", async () => {
    const session = fakeSession();
    const empty: LookupResult = { sources: [], item: null };
    await prepare({ storage: session.storage, tabId: 1, url: PAGE, lookup: async () => empty });
    const kept = await preview({ ...session, tabId: 1, url: PAGE });
    assert.deepEqual(kept, { answer: empty, fresh: false });
  });

  test("the popup's own answer is kept and replaces a running lookup", async () => {
    const session = fakeSession();
    const kept = { storage: session.storage, tabId: 1, url: PAGE };
    const held = heldLookup();
    const preparing = prepare({ ...kept, ...held });
    await started();

    await keepAnswer({ ...kept, answer: ANSWER });
    held.answer({ sources: [], item: null });
    await preparing;
    assert.deepEqual(await preview({ ...session, tabId: 1, url: PAGE }), FRESH);
  });
});
