// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";
import { detect } from "./detect.mjs";
import { ext, pageLinks, report } from "./ext.mjs";
import { feedChecker } from "./feeds.mjs";
import { errorMessage } from "./messages.mjs";
import { placeState, popupModel } from "./popup-model.mjs";
import { keepPlayable } from "./status.mjs";

const content = document.getElementById("content");
const NOTHING = "Nothing to add on this page.";
const ACTION_LABELS = { inbox: "Inbox", queue: "Queue" };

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

// The background drops its lookup for the tab and redraws the icon, and after a subscription it
// syncs the list.
function changed(tab, { subscribed = false } = {}) {
  ext.runtime.sendMessage({ type: "changed", tabId: tab.id, subscribed }).catch(() => {});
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
      report(errorMessage(error), true);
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
    changed(tab, { subscribed: true });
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

async function main() {
  const { instance, token } = await ext.storage.local.get(["instance", "token"]);
  if (!token) {
    report("Connect this browser to your Sikio first.");
    content.replaceChildren(optionsButton());
    return;
  }

  // Only a page the extension detected goes to Sikio, as the API asks. The feed check matches
  // the toolbar button and shares its answers in storage.session.
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  const playable = feedChecker({ storage: ext.storage.session });
  const detected = await keepPlayable(detect(tab.url, await pageLinks(tab.id)), tab.url, playable);
  if (popupModel(detected).empty) {
    report(NOTHING);
    return;
  }

  report("Looking…");
  const api = createClient(instance, { token });
  const model = popupModel(await api.lookup(tab.url));
  report(model.empty ? NOTHING : "");

  const sections = [];
  if (model.item) sections.push(section("This page", [itemRow(api, tab, model.item)]));
  if (model.sources.length > 0) {
    sections.push(section("Sources", model.sources.map((s) => sourceRow(api, tab, s))));
  }
  content.replaceChildren(...sections);
}

main().catch((error) => {
  report(errorMessage(error), true);
  if (error?.code === "invalid_token") content.replaceChildren(optionsButton());
});
