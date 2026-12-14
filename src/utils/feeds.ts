// SPDX-License-Identifier: AGPL-3.0-or-later

// Sikio rejects feeds without anything to play, such as news and blog feeds. A page that links
// only those offers nothing to add. The check reads the feed in the browser, so the page stays
// unknown to Sikio.

import type { StorageArea } from "./storage-area";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TIMEOUT_MS = 10_000;
// The root element and the first items come first, which is all the rules need.
const PREFIX_BYTES = 512 * 1024;

/**
 * Returns whether an RSS document has something Sikio plays, by the rules of Sikio's parser
 * (`lib/sikio/feeds/parser.ex`): a
 * PeerTube generator, an audio enclosure, a video enclosure with `media:embed`, or the
 * `itunes` or `podcast` namespace on the root element. Atom feeds play only from YouTube,
 * which the extension detects by its address.
 */
export function playableFeed(text: string): boolean {
  // Post text may quote markup that is no element of the feed. The prefix may cut a section off.
  const xml = text
    .replace(/<!\[CDATA\[[\s\S]*?(?:\]\]>|$)/g, "")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "");

  const root = xml.match(/<rss\b[^>]*>/i)?.[0];
  if (!root) return false;
  if (/\sxmlns:(?:itunes|podcast)\s*=/i.test(root)) return true;
  if (/<generator>\s*PeerTube/i.test(xml)) return true;

  for (const [entry] of xml.matchAll(/<item\b[\s\S]*?(?:<\/item>|$)/gi)) {
    const types = [...entry.matchAll(/<enclosure\b[^>]*>/gi)].map(
      ([tag]) => tag.match(/\stype\s*=\s*["']([^"']*)["']/i)?.[1]?.toLowerCase() ?? "",
    );
    if (types.some((type) => type.startsWith("audio/") || type === "application/ogg")) return true;
    const embedded = /<media:embed\b[^>]*\surl\s*=/i.test(entry);
    if (embedded && types.some((type) => type.startsWith("video/"))) return true;
  }
  return false;
}

/**
 * Returns whether the extension fetches `feedUrl` for a page at `pageUrl`. A feed on the page's
 * own host is always fetched. Any other feed needs https and a public host, so a page cannot
 * send requests into the local network.
 */
export function fetchable(feedUrl: string, pageUrl: string): boolean {
  const feed = new URL(feedUrl);
  if (feed.host === new URL(pageUrl).host) return true;
  return feed.protocol === "https:" && !localHost(feed.hostname);
}

function localHost(hostname: string): boolean {
  if (!hostname.includes(".") && !hostname.startsWith("[")) return true;
  if (/(?:^|\.)(?:localhost|local)$/i.test(hostname)) return true;

  const v4 = ipv4Start(hostname);
  if (v4) {
    const [a, b] = v4;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && b === 168)
    );
  }
  // Loopback, unique local fc00::/7 and link-local fe80::/10.
  return /^\[(?:::1?\]|f[cd][0-9a-f]*:|fe[89ab][0-9a-f]*:)/i.test(hostname);
}

// Returns the first two octets of an IPv4 host, including an IPv4-mapped IPv6 one. The URL
// parser writes IPv4 forms such as 3232235777 as dotted decimals and mapped ones in hex.
function ipv4Start(hostname: string): [number, number] | null {
  const dotted = hostname.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  if (dotted) return [Number(dotted[1]), Number(dotted[2])];

  const mapped = hostname.match(/^\[::ffff:([0-9a-f]{1,4}):[0-9a-f]{1,4}\]$/i);
  if (!mapped) return null;
  const high = Number.parseInt(mapped[1] ?? "", 16);
  return [high >> 8, high & 0xff];
}

export type Playable = (url: string, pageUrl: string) => Promise<boolean>;

interface KeptFeed {
  playable: boolean;
  until: number;
}

/**
 * Returns `playable(url, pageUrl)`, which fetches a feed without cookies and keeps the answer
 * for a day in `storage`, the extension's storage.session. A failed fetch counts as not playable
 * for an hour. A feed that is not `fetchable` is not playable. Concurrent checks of a feed share
 * one request.
 */
export function feedChecker({
  fetch = globalThis.fetch,
  storage,
  now = Date.now,
}: {
  fetch?: typeof globalThis.fetch;
  storage: StorageArea;
  now?: () => number;
}): Playable {
  const pending = new Map<string, Promise<boolean>>();

  return async (url, pageUrl) => {
    if (!fetchable(url, pageUrl)) return false;

    const key = `feed:${url}`;
    // A storage failure only costs the cached answer.
    const kept = await storage.get(key).then(
      (values) => values[key] as KeptFeed | undefined,
      () => undefined,
    );
    if (kept && now() < kept.until) return kept.playable;

    let check = pending.get(url);
    if (!check) {
      check = fetchPlayable(fetch, url).then(async (fetched) => {
        const until = now() + (fetched === undefined ? HOUR_MS : DAY_MS);
        const playable = fetched ?? false;
        await storage.set({ [key]: { playable, until } }).catch(() => {});
        return playable;
      });
      pending.set(url, check);
      check.finally(() => pending.delete(url));
    }
    return check;
  };
}

// Returns undefined for a failed fetch.
async function fetchPlayable(
  fetch: typeof globalThis.fetch,
  url: string,
): Promise<boolean | undefined> {
  try {
    const response = await fetch(url, {
      credentials: "omit",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return undefined;
    return playableFeed(await prefix(response));
  } catch {
    return undefined;
  }
}

async function prefix(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;

  while (bytes < PREFIX_BYTES) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.length;
    text += decoder.decode(value, { stream: true });
  }

  await reader.cancel();
  return text;
}
