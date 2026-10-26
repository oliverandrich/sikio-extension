// SPDX-License-Identifier: AGPL-3.0-or-later

// With the prefetch option, the background's lookup of a tab's page, kept in storage.session so
// the popup opens with it. storage.session survives an unloaded event page and is shared with
// the popup.

// Sikio reads a page for up to 30 seconds; the request itself times out after 45.
const TIMEOUT_MS = 45_000;
// The account may change its library in Sikio, so an older answer is looked up again.
const MAX_AGE_MS = 5 * 60 * 1000;

const key = (tabId) => `preview:${tabId}`;

/**
 * Runs `lookup` for `url` in tab `tabId` and keeps its answer. A failed lookup is kept as failed.
 * A newer `prepare` for the tab replaces this one, whose answer is then dropped.
 */
export async function prepare({ storage, tabId, url, lookup, now = Date.now }) {
  const id = crypto.randomUUID();
  const at = now();
  await storage.set({ [key(tabId)]: { url, id, at, pending: true } });

  let done;
  try {
    done = { url, id, at: now(), answer: await lookup(url) };
  } catch {
    done = { url, id, at: now(), failed: true };
  }

  const kept = (await storage.get(key(tabId)))[key(tabId)];
  if (kept?.id === id) await storage.set({ [key(tabId)]: done });
}

export async function dropPreview(storage, tabId) {
  await storage.remove(key(tabId));
}

/**
 * Returns the kept lookup answer for `url` in tab `tabId`, or null. A running lookup of `url`
 * is awaited until 45 seconds after it started. `onChanged` is storage.onChanged.
 */
export async function preview({ storage, onChanged, tabId, url, now = Date.now }) {
  const name = key(tabId);

  // Returns the answer, null, or undefined while a lookup of `url` runs.
  const settled = (entry) => {
    if (entry?.url !== url) return null;
    if (entry.pending) return undefined;
    if (entry.failed || now() - entry.at > MAX_AGE_MS) return null;
    return entry.answer;
  };

  // The listener is added before the read, so no change between both goes unseen.
  let listener;
  let timer;
  const changed = new Promise((resolve) => {
    listener = (changes, area) => {
      if (area !== "session" || !(name in changes)) return;
      const result = settled(changes[name].newValue);
      if (result !== undefined) resolve(result);
    };
    onChanged.addListener(listener);
  });

  try {
    const entry = (await storage.get(name))[name];
    const result = settled(entry);
    if (result !== undefined) return result;

    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), entry.at + TIMEOUT_MS - now());
    });
    return await Promise.race([changed, timeout]);
  } finally {
    onChanged.removeListener(listener);
    clearTimeout(timer);
  }
}
