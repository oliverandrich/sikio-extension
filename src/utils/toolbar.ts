// SPDX-License-Identifier: AGPL-3.0-or-later

// The toolbar button's icon and title for a page status. Each tab's status is kept in
// storage.session, so a scheme change redraws the icons without looking the pages up again.

import type { MessageKey } from "./i18n";
import type { PageStatus } from "./status";
import type { StorageArea } from "./storage-area";

// Grey where there is nothing to add; a check where Sikio already holds the page's content.
const ON = "sikio";
const OFF = "sikio-off";
const IN = "sikio-in";
/** The sizes of the PNG toolbar icons that scripts/icons.mjs renders. */
export const TOOLBAR_SIZES = [16, 32, 48, 128];

const TOOLBAR: Record<PageStatus, { title: MessageKey; icon: string }> = {
  none: { title: "toolbarNone", icon: OFF },
  available: { title: "toolbarAvailable", icon: ON },
  subscribed: { title: "toolbarSubscribed", icon: IN },
  in_library: { title: "toolbarInLibrary", icon: IN },
};

/**
 * Returns the toolbar button's icon and its title's message key for a page status. The icon is an SVG path, or with
 * `png` a map from size to path in the `dark` or light scheme's set.
 */
export function toolbarState(
  status: PageStatus,
  { png = false, dark = false }: { png?: boolean; dark?: boolean } = {},
): { title: MessageKey; icon: string | Record<number, string> } {
  const { title, icon } = TOOLBAR[status] ?? TOOLBAR.none;
  if (!png) return { title, icon: `icons/${icon}.svg` };

  const scheme = dark ? "dark" : "light";
  const sizes = TOOLBAR_SIZES.map((size) => [size, `icons/${scheme}/${icon}-${size}.png`]);
  return { title, icon: Object.fromEntries(sizes) };
}

const key = (tabId: number) => `status:${tabId}`;

export async function keepStatus(
  storage: StorageArea,
  tabId: number,
  status: PageStatus,
): Promise<void> {
  await storage.set({ [key(tabId)]: status });
}

export async function dropStatus(storage: StorageArea, tabId: number): Promise<void> {
  await storage.remove(key(tabId));
}

/** Calls `show` for each tab with a kept status and `refresh` for each tab without one. */
export async function redraw<Tab extends { id: number }>({
  storage,
  tabs,
  show,
  refresh,
}: {
  storage: StorageArea;
  tabs: Tab[];
  show: (tabId: number, status: PageStatus) => Promise<void>;
  refresh: (tab: Tab) => void;
}): Promise<void> {
  const kept = await storage.get(tabs.map((tab) => key(tab.id)));
  await Promise.all(
    tabs.map(async (tab) => {
      const status = kept[key(tab.id)] as PageStatus | undefined;
      if (status) await show(tab.id, status);
      else refresh(tab);
    }),
  );
}
