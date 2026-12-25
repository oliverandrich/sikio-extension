// SPDX-License-Identifier: AGPL-3.0-or-later

// The extension's own values: lasting ones in storage.local, those of one browser session in
// storage.session. Each item's key is the storage key without its area.

import { storage } from "#imports";
import type { ConnectResult, SignIn } from "./connect";

/** The connected Sikio's address, with a trailing slash. */
export const instanceItem = storage.defineItem<string>("local:instance");
/** The API token of the connected account. */
export const tokenItem = storage.defineItem<string>("local:token");
/** The name Sikio lists this browser under, such as "Firefox on mac". */
export const clientItem = storage.defineItem<string>("local:client");
/** Whether the background looks pages up for the popup. */
export const prefetchItem = storage.defineItem<boolean>("local:prefetch", { fallback: false });
/**
 * Whether the toolbar is dark. Chrome shows PNG icons, which cannot follow the colour scheme.
 * storage.local keeps it across browser starts, so the first icons after a start match it.
 */
export const darkItem = storage.defineItem<boolean>("local:dark", { fallback: false });

/**
 * The sign-in that waits for its redirect. Safari on iOS clears storage.session and numbers the
 * tabs anew after a switch to another app, so it is in storage.local and names no tab.
 */
export const connectingItem = storage.defineItem<SignIn>("local:connecting");
/** Set while a code is exchanged. A new background that finds it reports the lost exchange. */
export const exchangingItem = storage.defineItem<boolean>("local:exchanging");
/** The sign-in's tab and the options page that started it, while their ids are valid. */
export const signInTabsItem = storage.defineItem<{ tab: number; opener?: number }>(
  "session:signInTabs",
);
/** How the last sign-in ended, until the options page has shown it. */
export const connectResultItem = storage.defineItem<ConnectResult>("session:connectResult");

/**
 * Returns instance, token, client name and prefetch from one storage call. A reconnect writes
 * instance and token together, so a reader never pairs one instance with another's token.
 */
export async function readSettings() {
  const [instance, token, client, prefetch] = await storage.getItems([
    instanceItem,
    tokenItem,
    clientItem,
    prefetchItem,
  ]);
  return {
    instance: instance?.value as string | null,
    token: token?.value as string | null,
    client: client?.value as string | null,
    prefetch: prefetch?.value as boolean,
  };
}

/** Saves a new connection's instance, token and client name in one storage call. */
export async function saveConnection(instance: string, token: string, client: string) {
  await storage.setItems([
    { item: instanceItem, value: instance },
    { item: tokenItem, value: token },
    { item: clientItem, value: client },
  ]);
}
