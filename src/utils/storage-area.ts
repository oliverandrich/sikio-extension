// SPDX-License-Identifier: AGPL-3.0-or-later

/** The part of a `browser.storage` area the modules use, so tests can pass a fake. */
export interface StorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}
