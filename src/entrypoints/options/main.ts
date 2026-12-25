// SPDX-License-Identifier: AGPL-3.0-or-later

import "@/assets/app.css";
import { browser } from "#imports";
import { Check, ExternalLink } from "lucide";
import { hostPattern, instanceBase, instanceHost } from "@/utils/api";
import { t, translatePage } from "@/utils/i18n";
import { icon } from "@/utils/icon";
import { clientLabel, errorMessage } from "@/utils/messages";
import type { BackgroundMessage } from "@/utils/protocol";
import { report } from "@/utils/report";
import {
  connectResultItem,
  prefetchItem,
  readSettings,
  tokenItem,
} from "@/utils/settings";

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = byId<HTMLFormElement>("connect-form");
const input = byId<HTMLInputElement>("instance");
const button = byId<HTMLButtonElement>("connect");
const connected = byId<HTMLElement>("connected");

translatePage();
byId("connected-icon").append(icon(Check));
byId("open-instance").append(icon(ExternalLink, 14));

// A connected browser shows its Sikio; the form returns for another one or after disconnecting.
function show({
  instance,
  token = null,
  client = null,
}: {
  instance: string | null;
  token?: string | null;
  client?: string | null;
}) {
  input.value = instance ?? "";
  connected.hidden = !token;
  form.hidden = Boolean(token);
  byId("connected-instance").textContent = instanceHost(instance);
  byId<HTMLAnchorElement>("open-instance").href = instance ?? "";
  byId("connected-client").textContent = client ? t("connectedAs", client) : "";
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
      report(t("needsAccess"), true);
      return;
    }

    report(t("waiting"));
    // Only Firefox offers getBrowserInfo.
    const runtime = browser.runtime as typeof browser.runtime & {
      getBrowserInfo?: () => Promise<{ name: string }>;
    };
    const client = clientLabel(
      ...(await Promise.all([runtime.getBrowserInfo?.(), runtime.getPlatformInfo()])),
      import.meta.env.BROWSER,
    );
    const message: BackgroundMessage = { type: "connect", instance: base.href, client };
    await browser.runtime.sendMessage(message);
  } catch (error) {
    report(errorMessage(error), true);
  } finally {
    // Connecting again while a sign-in waits replaces that sign-in.
    button.disabled = false;
  }
});

// The background connects and leaves the result in storage. A suspended page misses the change,
// so it also looks when it is shown again.
async function showResult() {
  const result = await connectResultItem.getValue();
  if (!result) return;
  await connectResultItem.removeValue();
  if ("error" in result) {
    report(errorMessage(result.error), true);
    return;
  }
  show(await readSettings());
  report(result.previous ? t("connectedPrevious", result.previous) : t("connected"));
}

connectResultItem.watch(() => void showResult());
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) showResult();
});

const prefetch = byId<HTMLInputElement>("prefetch");
prefetch.addEventListener("change", () => prefetchItem.setValue(prefetch.checked));

byId("disconnect").addEventListener("click", async () => {
  await tokenItem.removeValue();
  show({ instance: input.value || null });
  report(t("disconnected"));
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
if (!reachable) report(t("accessRemoved"), true);
// The browser may have discarded the page during the sign-in.
await showResult();
