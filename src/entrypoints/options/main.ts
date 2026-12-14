// SPDX-License-Identifier: AGPL-3.0-or-later

import "@/assets/app.css";
import { browser } from "#imports";
import { Check, createElement, ExternalLink } from "lucide";
import { hostPattern, instanceBase } from "@/utils/api";
import { connect } from "@/utils/connect";
import { clientLabel, errorMessage } from "@/utils/messages";
import { report } from "@/utils/report";
import {
  clientItem,
  instanceItem,
  prefetchItem,
  readSettings,
  saveConnection,
  tokenItem,
} from "@/utils/settings";

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = byId<HTMLFormElement>("connect-form");
const input = byId<HTMLInputElement>("instance");
const button = byId<HTMLButtonElement>("connect");
const connected = byId<HTMLElement>("connected");

const icon = (node: typeof Check, size: number) =>
  createElement(node, { width: size, height: size, "aria-hidden": "true" });
byId("connected-icon").append(icon(Check, 16));
byId("open-instance").append(icon(ExternalLink, 14));

// A connected browser shows its Sikio; the form returns for another one or after disconnecting.
function show({ instance, token }: { instance: string | null; token?: string | null }) {
  input.value = instance ?? "";
  connected.hidden = !token;
  form.hidden = Boolean(token);
  byId("connected-instance").textContent = URL.parse(instance ?? "")?.host ?? instance ?? "";
  byId<HTMLAnchorElement>("open-instance").href = instance ?? "";
  clientItem.getValue().then((client) => {
    byId("connected-client").textContent = client ? `Connected as ${client}` : "";
  });
}

byId("change").addEventListener("click", () => {
  form.hidden = false;
  input.select();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  // Disabled before any await, so a second submit starts no second sign-in.
  if (button.disabled) return;
  button.disabled = true;
  report("");

  try {
    const base = instanceBase(input.value.trim());
    const pattern = hostPattern(base);

    // Firefox grants a permission only while the click is being handled, so this request comes
    // before any other await.
    if (!(await browser.permissions.request({ origins: [pattern] }))) {
      report("Sikio needs access to its own address to add and subscribe.", true);
      return;
    }

    report("Waiting for the sign-in tab…");
    // Only Firefox offers getBrowserInfo.
    const runtime = browser.runtime as typeof browser.runtime & {
      getBrowserInfo?: () => Promise<{ name: string }>;
    };
    const client = clientLabel(
      ...(await Promise.all([runtime.getBrowserInfo?.(), runtime.getPlatformInfo()])),
    );
    const token = await connect({ instance: base.href, tabs: browser.tabs, fetch, client });

    const previous = await instanceItem.getValue();
    await saveConnection(base.href, token, client);
    show({ instance: base.href, token });

    if (!previous || previous === base.href) {
      report("Connected.");
      return;
    }

    // The previous instance's access goes, unless both share a host pattern. Its connection
    // stays listed in that Sikio.
    const old = hostPattern(instanceBase(previous));
    if (old !== pattern) await browser.permissions.remove({ origins: [old] });
    const settings = "Settings → Browser extensions";
    report(`Connected. ${previous} still lists this browser under ${settings}.`);
  } catch (error) {
    report(errorMessage(error), true);
  } finally {
    button.disabled = false;
    // A closed sign-in tab leaves another tab in front, not necessarily this page.
    const self = await browser.tabs.getCurrent();
    if (self?.id !== undefined) await browser.tabs.update(self.id, { active: true });
  }
});

const prefetch = byId<HTMLInputElement>("prefetch");
prefetch.addEventListener("change", () => prefetchItem.setValue(prefetch.checked));

byId("disconnect").addEventListener("click", async () => {
  await tokenItem.removeValue();
  connected.hidden = true;
  form.hidden = false;
  report("Disconnected.");
});

// Firefox lets a person withhold the content script's access to websites, which leaves the
// toolbar button without anything to show.
const PAGES = { origins: browser.runtime.getManifest().content_scripts?.[0]?.matches ?? [] };
const pages = byId<HTMLElement>("pages");

byId("allow-pages").addEventListener("click", async () => {
  pages.hidden = await browser.permissions.request(PAGES);
});

const [pagesAllowed, saved] = await Promise.all([
  browser.permissions.contains(PAGES),
  readSettings(),
]);
prefetch.checked = saved.prefetch;
pages.hidden = pagesAllowed;

// A host permission revoked in the browser's settings leaves the token without access.
const reachable =
  !saved.token ||
  (await browser.permissions.contains({
    origins: [hostPattern(instanceBase(saved.instance ?? undefined))],
  }));

show(reachable ? saved : { instance: saved.instance });
if (!reachable) report("Access to your Sikio was removed in the browser. Connect again.", true);
