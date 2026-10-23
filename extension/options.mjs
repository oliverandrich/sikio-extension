// SPDX-License-Identifier: AGPL-3.0-or-later

import { hostPattern, instanceBase } from "./api.mjs";
import { connect } from "./connect.mjs";
import { clientLabel, errorMessage } from "./messages.mjs";

// Chrome offers the same promise-based APIs under `chrome`.
const ext = globalThis.browser ?? globalThis.chrome;

const form = document.getElementById("connect-form");
const input = document.getElementById("instance");
const button = document.getElementById("connect");
const connected = document.getElementById("connected");
const status = document.getElementById("status");

function show({ instance, token }) {
  input.value = instance ?? "";
  connected.hidden = !token;
  document.getElementById("connected-instance").textContent = instance ?? "";
}

function report(text, isError = false) {
  status.textContent = text;
  status.classList.toggle("error", isError);
}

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
    if (!(await ext.permissions.request({ origins: [pattern] }))) {
      report("Sikio needs access to its own address to add and subscribe.", true);
      return;
    }

    report("Waiting for the sign-in window…");
    const client = clientLabel(
      ...(await Promise.all([ext.runtime.getBrowserInfo?.(), ext.runtime.getPlatformInfo()])),
    );
    const token = await connect({ instance: base.href, identity: ext.identity, fetch, client });

    const previous = (await ext.storage.local.get("instance")).instance;
    await ext.storage.local.set({ instance: base.href, token });
    show({ instance: base.href, token });

    if (!previous || previous === base.href) {
      report("Connected.");
      return;
    }

    // The previous instance's access goes, unless both share a host pattern. Its connection
    // stays listed in that Sikio.
    const old = hostPattern(instanceBase(previous));
    if (old !== pattern) await ext.permissions.remove({ origins: [old] });
    const settings = "Settings → Browser extensions";
    report(`Connected. ${previous} still lists this browser under ${settings}.`);
  } catch (error) {
    report(errorMessage(error), true);
  } finally {
    button.disabled = false;
  }
});

document.getElementById("disconnect").addEventListener("click", async () => {
  await ext.storage.local.remove("token");
  connected.hidden = true;
  report("Disconnected.");
});

// Firefox lets a person withhold the content script's access to websites, which leaves the page
// action without anything to show.
const PAGES = { origins: ext.runtime.getManifest().content_scripts[0].matches };
const pages = document.getElementById("pages");

document.getElementById("allow-pages").addEventListener("click", async () => {
  pages.hidden = await ext.permissions.request(PAGES);
});

const [pagesAllowed, saved] = await Promise.all([
  ext.permissions.contains(PAGES),
  ext.storage.local.get(["instance", "token"]),
]);
pages.hidden = pagesAllowed;

// A host permission revoked in the browser's settings leaves the token without access.
const reachable =
  !saved.token ||
  (await ext.permissions.contains({ origins: [hostPattern(instanceBase(saved.instance))] }));

show(reachable ? saved : { instance: saved.instance });
if (!reachable) report("Access to your Sikio was removed in the browser. Connect again.", true);
