// SPDX-License-Identifier: AGPL-3.0-or-later

import "@/assets/app.css";
import { type Browser, browser } from "#imports";
import {
  Check,
  type IconNode,
  Inbox,
  ListPlus,
  Mic,
  Plus,
  SlidersHorizontal,
  Video,
} from "lucide";
import { type Client, createClient, instanceHost, type LookupResult } from "@/utils/api";
import { dropRejectedToken } from "@/utils/connect";
import { detect } from "@/utils/detect";
import { tokenRejected } from "@/utils/errors";
import { type MessageKey, t, translatePage } from "@/utils/i18n";
import { icon, labelled } from "@/utils/icon";
import { feedChecker } from "@/utils/feeds";
import { errorMessage } from "@/utils/messages";
import { type Action, placeState, popupModel } from "@/utils/popup-model";
import { keepAnswer, type Preview, preview, replaces } from "@/utils/previews";
import type { BackgroundMessage } from "@/utils/protocol";
import { report } from "@/utils/report";
import { readSettings } from "@/utils/settings";
import { keepPlayable } from "@/utils/status";
import { pageLinks } from "@/utils/tabs";

type Tab = Browser.tabs.Tab & { id: number; url: string };
type Model = ReturnType<typeof popupModel>;

translatePage();
const content = document.getElementById("content") as HTMLElement;
const host = document.getElementById("host") as HTMLElement;
const options = document.getElementById("options") as HTMLButtonElement;
options.append(icon(SlidersHorizontal));
options.addEventListener("click", () => browser.runtime.openOptionsPage());
// The body takes only the first focus. Later it would be a tab stop without a function.
document.body.addEventListener("blur", () => (document.body.tabIndex = -1), { once: true });
const NOTHING = t("nothingHere");
const ACTION_LABELS: Record<Action, MessageKey> = { inbox: "inbox", queue: "queue" };
const META = "text-meta text-muted";
// An item and its source often share a picture; each path is requested once.
const pictures = new Map<string, Promise<Blob>>();
// A lookup shorter than this shows no "Looking…".
const PATIENCE_MS = 200;
// Whether a button was pressed. An answer looked up before that no longer replaces the content.
let acted = false;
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

function optionsButton() {
  return element("button", {
    text: t("openOptions"),
    className: "btn-primary self-start px-3 py-2",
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
    acted = true;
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
    if (!pictures.has(path)) pictures.set(path, api.picture(path));
    pictures
      .get(path)
      ?.then(async (blob) => {
        const img = document.createElement("img");
        img.alt = "";
        img.className = "size-full object-cover";
        img.src = URL.createObjectURL(blob);
        // A body that is no image keeps the initial. A decoded image needs its URL no longer.
        try {
          await img.decode();
          initial.replaceWith(img);
        } finally {
          URL.revokeObjectURL(img.src);
        }
      })
      .catch(() => {});
  }
  return frame;
}

const subscribed = () =>
  element(
    "span",
    { className: "inline-flex items-center gap-1 text-meta font-semibold text-signal-strong" },
    labelled(Check, t("subscribed"), 14),
  );

function sourceRow(api: Client, tab: Tab, source: Model["sources"][number]) {
  const subscribe = actionButton(
    labelled(Plus, t("subscribe"), 14),
    async () => {
      await api.subscribe(source.feedUrl);
      subscribe.replaceWith(subscribed());
      changed(tab);
    },
    "btn-secondary px-3 py-1.5",
  );
  const kind = element(
    "div",
    { className: `flex items-center gap-1 ${META}` },
    labelled(source.podcast ? Mic : Video, source.kind, 12),
  );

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
          labelled(ACTION_ICONS[at], t(ACTION_LABELS[at])),
          async () => {
            const added = (await api.add(tab.url, at)) as { place?: string } | undefined;
            const next = placeState(added?.place ?? at);
            place.textContent = next.place ?? "";
            offer(next.actions);
            changed(tab);
          },
          [
            "btn flex-1 py-2.5 not-first:border-l not-first:border-line",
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
  return element("section", { className: "card overflow-hidden" }, [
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
      text: t("sourcesHere"),
      className: "px-1 pb-1 text-meta font-semibold tracking-wide text-muted uppercase",
    }),
    element(
      "div",
      { className: "card divide-y divide-line overflow-hidden" },
      sources.map((s) => sourceRow(api, tab, s)),
    ),
  ]);
}

// With the prefetch option, the background has looked the page up already or is doing so.
async function prepared(tab: Tab, running = false) {
  const session = { storage: browser.storage.session, onChanged: browser.storage.onChanged };
  return preview({ ...session, tabId: tab.id, url: tab.url, running }).catch(() => null);
}

// Only a page the extension detected goes to Sikio, as the API asks. The feed check matches the
// toolbar button and shares its answers in storage.session. Returns null for any other
// page, and "unread" for a website whose links the extension cannot read.
async function look(api: Client, tab: Tab): Promise<LookupResult | "unread" | null> {
  const playable = feedChecker({ storage: browser.storage.session });
  const links = await pageLinks(tab.id);
  const detected = await keepPlayable(detect(tab.url, links ?? []), tab.url, playable);
  if (detected.sources.length === 0 && !detected.item) {
    return links || !/^https?:/.test(tab.url) ? null : "unread";
  }

  return api.lookup(tab.url);
}

async function main() {
  const { instance, token, prefetch } = await stored;
  host.textContent = instanceHost(instance);
  if (!instance || !token) {
    report(t("connectFirst"));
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
  const looking = setTimeout(() => report(t("looking")), PATIENCE_MS);
  let kept: Preview | null = null;
  let found: LookupResult | "unread" | null;
  try {
    kept = prefetch ? await prepared(tab) : null;
    found = kept ? kept.answer : await look(api, tab);
  } finally {
    clearTimeout(looking);
  }
  if (found === "unread") {
    report(t("reloadPage"));
    return;
  }
  show(api, tab, found);
  if (!prefetch || !found || kept?.fresh) return;

  // With the prefetch option, the next opening shows this answer at once. A stale answer stays in
  // view until the background's running lookup or an own one answers.
  let answer = found;
  if (kept) {
    try {
      answer = (await prepared(tab, true))?.answer ?? (await api.lookup(tab.url));
    } catch (error) {
      // The content in view stays usable. Only a rejected token needs the person's attention.
      if (tokenRejected(error)) throw error;
      return;
    }
  }
  if (acted || !replaces(answer, found)) return;
  if (JSON.stringify(answer) !== JSON.stringify(found)) show(api, tab, answer);
  await keepAnswer({ storage: browser.storage.session, tabId: tab.id, url: tab.url, answer });
}

function show(api: Client, tab: Tab, answer: LookupResult | null) {
  const model = popupModel(answer ?? {});
  report(model.empty ? NOTHING : "");

  const sections: Node[] = [];
  if (model.item) sections.push(itemCard(api, tab, model.item));
  if (model.sources.length > 0) sections.push(sourcesBox(api, tab, model.sources));
  content.replaceChildren(...sections);
}

main().catch((error) => {
  failed(error);
  if (tokenRejected(error)) content.replaceChildren(optionsButton());
});
