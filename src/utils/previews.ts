// SPDX-License-Identifier: AGPL-3.0-or-later

// With the prefetch option, the background's lookup of a tab's page, kept in storage.session so
// the popup opens with it. storage.session survives an unloaded event page and is shared with
// the popup.

import type { Lookup, LookupResult } from "./api";
import type { StorageArea } from "./storage-area";

// Sikio reads a page for up to 30 seconds; the request itself times out after 45.
const TIMEOUT_MS = 45_000;
// The account may change its library in Sikio, so an older answer is looked up again.
const MAX_AGE_MS = 5 * 60 * 1000;

const key = (tabId: number) => `preview:${tabId}`;

interface Kept {
  url: string;
  id: string;
  at: number;
  pending?: true;
  failed?: true;
  answer?: LookupResult;
}

/** The part of `browser.storage.onChanged` that `preview` uses. */
export interface StorageChanged {
  addListener(listener: ChangeListener): void;
  removeListener(listener: ChangeListener): void;
}

type ChangeListener = (
  changes: Record<string, { newValue?: unknown }>,
  area: string,
) => void;

/**
 * Runs `lookup` for `url` in tab `tabId` and keeps its answer. A failed lookup is kept as failed.
 * A newer `prepare` for the tab replaces this one, whose answer is then dropped.
 */
export async function prepare({
  storage,
  tabId,
  url,
  lookup,
  now = Date.now,
}: {
  storage: StorageArea;
  tabId: number;
  url: string;
  lookup: Lookup;
  now?: () => number;
}): Promise<void> {
  const id = crypto.randomUUID();
  const at = now();
  await storage.set({ [key(tabId)]: { url, id, at, pending: true } });

  let done: Kept;
  try {
    done = { url, id, at: now(), answer: await lookup(url) };
  } catch {
    done = { url, id, at: now(), failed: true };
  }

  const kept = (await storage.get(key(tabId)))[key(tabId)] as Kept | undefined;
  if (kept?.id === id) await storage.set({ [key(tabId)]: done });
}

export async function dropPreview(storage: StorageArea, tabId: number): Promise<void> {
  await storage.remove(key(tabId));
}

/**
 * Returns the kept lookup answer for `url` in tab `tabId`, or null. A running lookup of `url`
 * is awaited until 45 seconds after it started. `onChanged` is storage.onChanged.
 */
export async function preview({
  storage,
  onChanged,
  tabId,
  url,
  now = Date.now,
}: {
  storage: StorageArea;
  onChanged: StorageChanged;
  tabId: number;
  url: string;
  now?: () => number;
}): Promise<LookupResult | null> {
  const name = key(tabId);

  // Returns the answer, null, or undefined while a lookup of `url` runs.
  const settled = (entry: Kept | undefined): LookupResult | null | undefined => {
    if (entry?.url !== url) return null;
    if (entry.pending) return undefined;
    if (entry.failed || now() - entry.at > MAX_AGE_MS) return null;
    return entry.answer ?? null;
  };

  // The listener is added before the read, so no change between both goes unseen.
  let listener: ChangeListener = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = new Promise<LookupResult | null>((resolve) => {
    listener = (changes, area) => {
      const change = changes[name];
      if (area !== "session" || !change) return;
      const result = settled(change.newValue as Kept | undefined);
      if (result !== undefined) resolve(result);
    };
    onChanged.addListener(listener);
  });

  try {
    const entry = (await storage.get(name))[name] as Kept | undefined;
    const result = settled(entry);
    if (result !== undefined || !entry) return result ?? null;
    const left = entry.at + TIMEOUT_MS - now();
    if (left <= 0) return null;

    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), left);
    });
    return await Promise.race([changed, timeout]);
  } finally {
    onChanged.removeListener(listener);
    clearTimeout(timer);
  }
}
