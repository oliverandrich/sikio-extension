// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Remembers the last lookup per tab, so a new subscription list does not send every open item
 * page to Sikio again. The pending promise is stored, not its result, so a cached request during
 * a pending one waits for it, and a forgotten tab's late result goes nowhere.
 */
export function lookupCache() {
  const entries = new Map();

  return {
    /**
     * Returns a lookup for the tab around `lookup`. With `cached`, an equal URL reuses the tab's
     * last result; without it, a new request replaces it. A failed request is not kept.
     */
    lookup(tabId, lookup, { cached = false } = {}) {
      return (url) => {
        const last = entries.get(tabId);
        if (cached && last?.url === url) return last.promise;

        // An async function calls `lookup` at once and turns a synchronous throw into a rejection.
        const promise = (async () => lookup(url))();
        entries.set(tabId, { url, promise });
        promise.catch(() => {
          if (entries.get(tabId)?.promise === promise) entries.delete(tabId);
        });
        return promise;
      };
    },

    forget(tabId) {
      entries.delete(tabId);
    },

    clear() {
      entries.clear();
    },
  };
}
