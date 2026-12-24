// SPDX-License-Identifier: AGPL-3.0-or-later

// With the prefetch option, the background's lookup of a tab's page, kept in storage.session so
// the popup opens with it. storage.session survives an unloaded event page and is shared with
// the popup.

import { isEmpty, type Lookup, type LookupResult } from "./api";
import type { StorageArea } from "./storage-area";

// Sikio reads a page for up to 30 seconds; the request itself times out after 45.
const TIMEOUT_MS = 45_000;
// The account may change its library in Sikio, so an older answer is stale.
const MAX_AGE_MS = 5 * 60 * 1000;

const PREFIX = "preview:";
const key = (tabId: number) => `${PREFIX}${tabId}`;

interface Kept {
  url: string;
  id: string;
  at: number;
  pending?: true;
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
 * Runs `lookup` for `url` in tab `tabId` and keeps its answer. The page's last answer stays while
 * the lookup runs, and stays as stale when it fails or finds nothing.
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
  const last = (await storage.get(key(tabId)))[key(tabId)] as Kept | undefined;
  const answer = last?.url === url ? last.answer : undefined;
  await storage.set({ [key(tabId)]: { url, id, at, pending: true, ...(answer && { answer }) } });

  const found = await lookup(url).catch(() => undefined);
  const done: Kept =
    found && (!answer || replaces(found, answer))
      ? { url, id, at: now(), answer: found }
      : { url, id, at: 0, ...(answer && { answer }) };

  const kept = (await storage.get(key(tabId)))[key(tabId)] as Kept | undefined;
  if (kept?.id === id) await storage.set({ [key(tabId)]: done });
}

/** Keeps an answer the popup looked up itself. A running `prepare` for the tab is replaced. */
export async function keepAnswer({
  storage,
  tabId,
  url,
  answer,
}: {
  storage: StorageArea;
  tabId: number;
  url: string;
  answer: LookupResult;
}): Promise<void> {
  const kept: Kept = { url, id: crypto.randomUUID(), at: Date.now(), answer };
  await storage.set({ [key(tabId)]: kept });
}

/** Drops the kept answers of every tab, which belong to the account that was connected. */
export async function dropPreviews(storage: StorageArea): Promise<void> {
  const names = Object.keys(await storage.get(null)).filter((name) => name.startsWith(PREFIX));
  if (names.length > 0) await storage.remove(names);
}

/**
 * Returns whether `answer` replaces `shown`. Sikio also answers with nothing for a page it could
 * not read in time, so an empty answer replaces no content.
 */
export function replaces(answer: LookupResult, shown: LookupResult): boolean {
  return !isEmpty(answer) || isEmpty(shown);
}

export async function dropPreview(storage: StorageArea, tabId: number): Promise<void> {
  await storage.remove(key(tabId));
}

/** A kept answer. A stale one is empty, older than five minutes or being looked up again. */
export interface Preview {
  answer: LookupResult;
  fresh: boolean;
}

/**
 * Returns the kept lookup answer for `url` in tab `tabId`, or null. Without an earlier answer, a
 * running lookup of `url` is awaited until 45 seconds after it started. With `running`, that
 * lookup is awaited despite an earlier answer, and a stale answer counts as none. `onChanged` is
 * storage.onChanged.
 */
export async function preview({
  storage,
  onChanged,
  tabId,
  url,
  running = false,
  now = Date.now,
}: {
  storage: StorageArea;
  onChanged: StorageChanged;
  tabId: number;
  url: string;
  running?: boolean;
  now?: () => number;
}): Promise<Preview | null> {
  const name = key(tabId);

  // Returns the answer, null, or undefined while a lookup of `url` runs.
  const settled = (entry: Kept | undefined): Preview | null | undefined => {
    if (entry?.url !== url) return null;
    if (entry.pending && (running || !entry.answer)) return undefined;
    if (!entry.answer) return null;
    const recent = now() - entry.at <= MAX_AGE_MS;
    const fresh = !entry.pending && recent && !isEmpty(entry.answer);
    return fresh || !running ? { answer: entry.answer, fresh } : null;
  };

  // The listener is added before the read, so no change between both goes unseen.
  let listener: ChangeListener = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = new Promise<Preview | null>((resolve) => {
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
