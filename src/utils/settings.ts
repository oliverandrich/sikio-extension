// SPDX-License-Identifier: AGPL-3.0-or-later

// The extension's own values in storage.local. Each item's key is the storage key without its area.

import { storage } from "#imports";

/** The connected Sikio's address, with a trailing slash. */
export const instanceItem = storage.defineItem<string>("local:instance");
/** The API token of the connected account. */
export const tokenItem = storage.defineItem<string>("local:token");
/** Whether the background looks pages up for the popup. */
export const prefetchItem = storage.defineItem<boolean>("local:prefetch", { fallback: false });
/**
 * Whether the toolbar is dark. Chrome shows PNG icons, which cannot follow the colour scheme.
 * storage.local keeps it across browser starts, so the first icons after a start match it.
 */
export const darkItem = storage.defineItem<boolean>("local:dark", { fallback: false });
