// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";
import { dropRejectedToken } from "./connect.mjs";
import { detect } from "./detect.mjs";
import { ext, pageLinks, report } from "./ext.mjs";
import { feedChecker } from "./feeds.mjs";
import { errorMessage } from "./messages.mjs";
import { placeState, popupModel } from "./popup-model.mjs";
import { preview } from "./previews.mjs";
import { keepPlayable } from "./status.mjs";

const content = document.getElementById("content");
const NOTHING = "Nothing to add on this page.";
const ACTION_LABELS = { inbox: "Inbox", queue: "Queue" };
// Read once, so a 401 drops only the token this popup used.
const stored = ext.storage.local.get(["instance", "token", "prefetch"]);

// Titles come from third-party feeds, so every text goes in through textContent.
function element(tag, { text, className, onClick } = {}, children = []) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  if (onClick) node.addEventListener("click", onClick);
  node.append(...children);
  return node;
}

function optionsButton() {
  return element("button", { text: "Open options", onClick: () => ext.runtime.openOptionsPage() });
}

// The background redraws the tab's icon.
function changed(tab) {
  ext.runtime.sendMessage({ type: "changed", tabId: tab.id }).catch(() => {});
}

// A 401 means the account disconnected the extension in Sikio.
function failed(error) {
  report(errorMessage(error), true);
  stored.then(({ token }) => dropRejectedToken(ext.storage.local, token, error)).catch(() => {});
}

// Runs `action` with every button disabled. A failure shows below the rows, which stay usable.
function actionButton(text, action, className) {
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

function textBlock(...lines) {
  return element(
    "div",
    { className: "text" },
    lines.map(([text, className]) => element("div", { text, className })),
  );
}

function sourceRow(api, tab, source) {
  const done = element("span", { text: "Subscribed", className: "meta" });
  const subscribe = actionButton("Subscribe", async () => {
    await api.subscribe(source.feedUrl);
    subscribe.replaceWith(done);
    changed(tab);
  });

  return element("div", { className: "row" }, [
    textBlock([source.title, "title"], [source.kind, "meta"]),
    source.subscribed ? done : subscribe,
  ]);
}

function itemRow(api, tab, item) {
  const text = textBlock([item.title, "title"], [item.source ?? "", "meta"]);
  const place = element("div", { text: item.place ?? "", className: "meta" });
  text.append(place);
  const actions = element("div", { className: "actions" });

  // After adding, the item's new place decides which actions remain.
  const offer = (list) =>
    actions.replaceChildren(
      ...list.map((at) =>
        actionButton(
          ACTION_LABELS[at],
          async () => {
            const added = await api.add(tab.url, at);
            const next = placeState(added?.place ?? at);
            place.textContent = next.place ?? "";
            offer(next.actions);
            changed(tab);
          },
          at === "queue" ? undefined : "secondary",
        ),
      ),
    );
  offer(item.actions);

  return element("div", { className: "row" }, [text, actions]);
}

function section(title, rows) {
  return element("section", {}, [element("h2", { text: title }), ...rows]);
}

// With the prefetch option, the background has looked the page up already or is doing so.
async function prepared(tab) {
  report("Looking…");
  const session = { storage: ext.storage.session, onChanged: ext.storage.onChanged };
  return preview({ ...session, tabId: tab.id, url: tab.url }).catch(() => null);
}

// Only a page the extension detected goes to Sikio, as the API asks. The feed check matches the
// toolbar button and shares its answers in storage.session. Returns null for any other page.
async function look(api, tab) {
  const playable = feedChecker({ storage: ext.storage.session });
  const detected = await keepPlayable(detect(tab.url, await pageLinks(tab.id)), tab.url, playable);
  if (popupModel(detected).empty) return null;

  report("Looking…");
  return api.lookup(tab.url);
}

async function main() {
  const { instance, token, prefetch } = await stored;
  if (!token) {
    report("Connect this browser to your Sikio first.");
    content.replaceChildren(optionsButton());
    return;
  }

  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  const api = createClient(instance, { token });
  const kept = prefetch ? await prepared(tab) : null;
  const model = popupModel(kept ?? (await look(api, tab)) ?? {});
  report(model.empty ? NOTHING : "");

  const sections = [];
  if (model.item) sections.push(section("This page", [itemRow(api, tab, model.item)]));
  if (model.sources.length > 0) {
    sections.push(section("Sources", model.sources.map((s) => sourceRow(api, tab, s))));
  }
  content.replaceChildren(...sections);
}

main().catch((error) => {
  failed(error);
  if (error?.code === "invalid_token") content.replaceChildren(optionsButton());
});
