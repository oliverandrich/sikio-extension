// SPDX-License-Identifier: AGPL-3.0-or-later

import "@/assets/app.css";
import { type Browser, browser } from "#imports";
import {
  Check,
  createElement,
  type IconNode,
  Inbox,
  ListPlus,
  Mic,
  Plus,
  SlidersHorizontal,
  Video,
} from "lucide";
import { type Client, createClient, type LookupResult } from "@/utils/api";
import { dropRejectedToken } from "@/utils/connect";
import { detect } from "@/utils/detect";
import { hasCode } from "@/utils/errors";
import { feedChecker } from "@/utils/feeds";
import { errorMessage } from "@/utils/messages";
import { type Action, placeState, popupModel } from "@/utils/popup-model";
import { preview } from "@/utils/previews";
import type { BackgroundMessage } from "@/utils/protocol";
import { report } from "@/utils/report";
import { readSettings } from "@/utils/settings";
import { keepPlayable } from "@/utils/status";
import { pageLinks } from "@/utils/tabs";

type Tab = Browser.tabs.Tab & { id: number; url: string };
type Model = ReturnType<typeof popupModel>;

const content = document.getElementById("content") as HTMLElement;
const host = document.getElementById("host") as HTMLElement;
const options = document.getElementById("options") as HTMLButtonElement;
options.append(icon(SlidersHorizontal));
options.addEventListener("click", () => browser.runtime.openOptionsPage());
const NOTHING = "Nothing to add on this page.";
const ACTION_LABELS: Record<Action, string> = { inbox: "Inbox", queue: "Queue" };
const BUTTON = [
  "inline-flex items-center justify-center gap-1.5 rounded-control px-3 py-2",
  "text-label font-semibold disabled:opacity-60",
].join(" ");
const PRIMARY = `${BUTTON} bg-accent text-on-accent`;
const SECONDARY = `${BUTTON} border border-edge bg-surface text-ink hover:bg-ground`;
const META = "text-meta text-muted";
const CARD = "overflow-hidden rounded-lg border border-line bg-surface";
// Read once, so a 401 drops only the token this popup used.
const stored = readSettings();

// Titles come from third-party feeds, so every text goes in through textContent.
function element(
  tag: string,
  {
    text,
    className,
    onClick,
  }: { text?: string; className?: string; onClick?: () => void } = {},
  children: Node[] = [],
) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  if (onClick) node.addEventListener("click", onClick);
  node.append(...children);
  return node;
}

function icon(node: IconNode, size = 16) {
  return createElement(node, { width: size, height: size, "aria-hidden": "true" });
}

function optionsButton() {
  return element("button", {
    text: "Open options",
    className: `${PRIMARY} self-start`,
    onClick: () => browser.runtime.openOptionsPage(),
  });
}

// The background redraws the tab's icon.
function changed(tab: Tab) {
  const message: BackgroundMessage = { type: "changed", tabId: tab.id };
  browser.runtime.sendMessage(message).catch(() => {});
}

// A 401 means the account disconnected the extension in Sikio.
function failed(error: unknown) {
  report(errorMessage(error), true);
  stored
    .then(async ({ token }) => {
      if (token) await dropRejectedToken(browser.storage.local, token, error);
    })
    .catch(() => {});
}

// Runs `action` with every button disabled. A failure shows below the content, which stays usable.
function actionButton(label: Node[], action: () => Promise<void>, className: string) {
  const onClick = async () => {
    const buttons = [...content.querySelectorAll("button")];
    for (const button of buttons) button.disabled = true;
    report("");
    try {
      await action();
    } catch (error) {
      failed(error);
    } finally {
      for (const button of buttons) button.disabled = false;
    }
  };
  return element("button", { className, onClick }, label);
}

/**
 * Returns a square picture loaded through Sikio, with `title`'s initial until it arrives or when
 * there is none, as Sikio shows a source without artwork.
 */
function picture(api: Client, path: string | null, title: string, size: string) {
  const initial = element("span", { text: title.trim().charAt(0).toUpperCase() });
  const frame = element(
    "div",
    {
      className: [
        size,
        "flex shrink-0 items-center justify-center overflow-hidden rounded-md",
        "bg-selection font-semibold text-muted",
      ].join(" "),
    },
    [initial],
  );
  if (path) {
    api
      .picture(path)
      .then(async (blob) => {
        const img = document.createElement("img");
        img.alt = "";
        img.className = "size-full object-cover";
        img.src = URL.createObjectURL(blob);
        // A body that is no image keeps the initial.
        await img.decode().catch((error) => {
          URL.revokeObjectURL(img.src);
          throw error;
        });
        initial.replaceWith(img);
      })
      .catch(() => {});
  }
  return frame;
}

const subscribed = () =>
  element(
    "span",
    { className: "inline-flex items-center gap-1 text-meta font-semibold text-signal-strong" },
    [icon(Check, 14), document.createTextNode("Subscribed")],
  );

function sourceRow(api: Client, tab: Tab, source: Model["sources"][number]) {
  const subscribe = actionButton(
    [icon(Plus, 14), document.createTextNode("Subscribe")],
    async () => {
      await api.subscribe(source.feedUrl);
      subscribe.replaceWith(subscribed());
      changed(tab);
    },
    `${SECONDARY} py-1.5`,
  );
  const kind = element("div", { className: `flex items-center gap-1 ${META}` }, [
    icon(source.kind === "Podcast" ? Mic : Video, 12),
    document.createTextNode(source.kind),
  ]);

  return element("div", { className: "flex items-center gap-3 px-3 py-2.5" }, [
    picture(api, source.picture, source.title, "size-10"),
    element("div", { className: "min-w-0 flex-1" }, [
      element("div", { text: source.title, className: "truncate text-label font-semibold" }),
      kind,
    ]),
    source.subscribed ? subscribed() : subscribe,
  ]);
}

const ACTION_ICONS: Record<Action, IconNode> = { inbox: Inbox, queue: ListPlus };

function itemCard(api: Client, tab: Tab, item: NonNullable<Model["item"]>) {
  const place = element("div", {
    text: item.place ?? "",
    className: "mt-1 text-meta font-semibold text-signal-strong empty:hidden",
  });
  const actions = element("div", { className: "flex border-t border-line empty:hidden" });

  // After adding, the item's new place decides which actions remain.
  const offer = (list: Action[]): void =>
    actions.replaceChildren(
      ...list.map((at) =>
        actionButton(
          [icon(ACTION_ICONS[at]), document.createTextNode(ACTION_LABELS[at])],
          async () => {
            const added = (await api.add(tab.url, at)) as { place?: string } | undefined;
            const next = placeState(added?.place ?? at);
            place.textContent = next.place ?? "";
            offer(next.actions);
            changed(tab);
          },
          [
            "flex flex-1 items-center justify-center gap-1.5 py-2.5 text-label font-semibold",
            "not-first:border-l not-first:border-line disabled:opacity-60",
            at === "queue" ? "bg-accent text-on-accent" : "hover:bg-selection",
          ].join(" "),
        ),
      ),
    );
  offer(item.actions);

  const text = element("div", { className: "flex min-w-0 flex-col" }, [
    element("div", { text: item.source ?? "", className: `${META} font-semibold empty:hidden` }),
    element("div", {
      text: item.title,
      className: "mt-0.5 line-clamp-3 font-semibold leading-snug",
    }),
    element("div", { text: item.meta, className: `mt-auto pt-1 ${META} empty:hidden` }),
    place,
  ]);
  return element("section", { className: CARD }, [
    element("div", { className: "flex gap-3 p-3" }, [
      picture(api, item.picture, item.source ?? item.title, "size-24 shadow-sm"),
      text,
    ]),
    actions,
  ]);
}

function sourcesBox(api: Client, tab: Tab, sources: Model["sources"]) {
  return element("section", {}, [
    element("h2", {
      text: "Sources on this page",
      className: "px-1 pb-1 text-meta font-semibold tracking-wide text-muted uppercase",
    }),
    element(
      "div",
      { className: `${CARD} divide-y divide-line` },
      sources.map((s) => sourceRow(api, tab, s)),
    ),
  ]);
}

// With the prefetch option, the background has looked the page up already or is doing so.
async function prepared(tab: Tab) {
  report("Looking…");
  const session = { storage: browser.storage.session, onChanged: browser.storage.onChanged };
  return preview({ ...session, tabId: tab.id, url: tab.url }).catch(() => null);
}

// Only a page the extension detected goes to Sikio, as the API asks. The feed check matches the
// toolbar button and shares its answers in storage.session. Returns null for any other page.
async function look(api: Client, tab: Tab): Promise<LookupResult | null> {
  const playable = feedChecker({ storage: browser.storage.session });
  const detected = await keepPlayable(detect(tab.url, await pageLinks(tab.id)), tab.url, playable);
  if (detected.sources.length === 0 && !detected.item) return null;

  report("Looking…");
  return api.lookup(tab.url);
}

async function main() {
  const { instance, token, prefetch } = await stored;
  host.textContent = URL.parse(instance ?? "")?.host ?? "";
  if (!instance || !token) {
    report("Connect this browser to your Sikio first.");
    content.replaceChildren(optionsButton());
    return;
  }

  const [active] = await browser.tabs.query({ active: true, currentWindow: true });
  if (active?.id === undefined || !active.url) {
    report(NOTHING);
    return;
  }
  const tab: Tab = { ...active, id: active.id, url: active.url };
  const api = createClient(instance, { token });
  const kept = prefetch ? await prepared(tab) : null;
  const model = popupModel(kept ?? (await look(api, tab)) ?? {});
  report(model.empty ? NOTHING : "");

  const sections: Node[] = [];
  if (model.item) sections.push(itemCard(api, tab, model.item));
  if (model.sources.length > 0) sections.push(sourcesBox(api, tab, model.sources));
  content.replaceChildren(...sections);
}

main().catch((error) => {
  failed(error);
  if (hasCode(error) && error.code === "invalid_token") content.replaceChildren(optionsButton());
});
