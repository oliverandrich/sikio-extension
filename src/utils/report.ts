// SPDX-License-Identifier: AGPL-3.0-or-later

/** Shows `text` in the page's `#status` line, marked as an error when `isError` is set. */
export function report(text: string, isError = false) {
  const status = document.getElementById("status");
  if (!status) return;
  status.textContent = text;
  status.classList.toggle("text-danger", isError);
  status.classList.toggle("text-ink", !isError);
}
