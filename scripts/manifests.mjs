// SPDX-License-Identifier: AGPL-3.0-or-later

// extension/manifest.json is Firefox's manifest. browsers/<browser>.json holds a JSON merge
// patch (RFC 7396) for each other browser.

import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

/** Applies `patch` to `target` as RFC 7396 describes, without changing `target`. */
export function mergePatch(target, patch) {
  if (!isObject(patch)) return patch;

  const result = isObject(target) ? { ...target } : {};
  for (const [name, value] of Object.entries(patch)) {
    if (value === null) delete result[name];
    else result[name] = mergePatch(result[name], value);
  }
  return result;
}

/** Returns the manifest for `browser`: `firefox`, `chrome` or `safari`. */
export async function browserManifest(browser) {
  const manifest = await readJson("extension/manifest.json");
  if (browser === "firefox") return manifest;
  return mergePatch(manifest, await readJson(`browsers/${browser}.json`));
}

async function readJson(path) {
  return JSON.parse(await readFile(new URL(path, root), "utf8"));
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
