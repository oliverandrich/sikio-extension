// SPDX-License-Identifier: AGPL-3.0-or-later

import "@/assets/app.css";
import { type Browser, browser } from "#imports";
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
const NOTHING = "Nothing to add on this page.";
const ACTION_LABELS: Record<Action, string> = { inbox: "Inbox", queue: "Queue" };
const BUTTON = "rounded-control px-3 py-1.5 text-label font-semibold disabled:opacity-60";
const PRIMARY = `${BUTTON} bg-accent text-on-accent`;
const SECONDARY = `${BUTTON} border border-edge bg-surface text-ink hover:bg-ground`;
const META = "text-meta text-muted";
const TITLE = "[overflow-wrap:anywhere]";
// Rows of a section, divided by a line as in Sikio's lists.
const ROW = "flex items-center gap-3 border-line py-2 not-first-of-type:border-t";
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
    text: "Open options",
    className: PRIMARY,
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

// Runs `action` with every button disabled. A failure shows below the rows, which stay usable.
function actionButton(text: string, action: () => Promise<void>, className = PRIMARY) {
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
  return element("button", { text, className, onClick });
}

function textBlock(...lines: [string, string][]) {
  return element(
    "div",
    { className: "min-w-0 flex-1" },
    lines.map(([text, className]) => element("div", { text, className })),
  );
}

function sourceRow(api: Client, tab: Tab, source: Model["sources"][number]) {
  const done = element("span", { text: "Subscribed", className: META });
  const subscribe = actionButton("Subscribe", async () => {
    await api.subscribe(source.feedUrl);
    subscribe.replaceWith(done);
    changed(tab);
  });

  return element("div", { className: ROW }, [
    textBlock([source.title, TITLE], [source.kind, META]),
    source.subscribed ? done : subscribe,
  ]);
}

function itemRow(api: Client, tab: Tab, item: NonNullable<Model["item"]>) {
  const text = textBlock([item.title, TITLE], [item.source ?? "", META]);
  const place = element("div", { text: item.place ?? "", className: META });
  text.append(place);
  const actions = element("div", { className: "flex gap-1.5" });

  // After adding, the item's new place decides which actions remain.
  const offer = (list: Action[]): void =>
    actions.replaceChildren(
      ...list.map((at) =>
        actionButton(
          ACTION_LABELS[at],
          async () => {
            const added = (await api.add(tab.url, at)) as { place?: string } | undefined;
            const next = placeState(added?.place ?? at);
            place.textContent = next.place ?? "";
            offer(next.actions);
            changed(tab);
          },
          at === "queue" ? PRIMARY : SECONDARY,
        ),
      ),
    );
  offer(item.actions);

  return element("div", { className: ROW }, [text, actions]);
}

function section(title: string, rows: Node[]) {
  const heading = "mb-1 text-meta font-semibold tracking-wide text-muted uppercase";
  return element("section", {}, [element("h2", { text: title, className: heading }), ...rows]);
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
  if (model.item) sections.push(section("This page", [itemRow(api, tab, model.item)]));
  if (model.sources.length > 0) {
    sections.push(section("Sources", model.sources.map((s) => sourceRow(api, tab, s))));
  }
  content.replaceChildren(...sections);
}

main().catch((error) => {
  failed(error);
  if (hasCode(error) && error.code === "invalid_token") content.replaceChildren(optionsButton());
});
