// SPDX-License-Identifier: AGPL-3.0-or-later

import { createElement, type IconNode } from "lucide";

/** Returns a Lucide icon as an SVG element that screen readers skip. */
export function icon(node: IconNode, size = 16): SVGElement {
  return createElement(node, { width: size, height: size, "aria-hidden": "true" });
}

/** Returns an icon followed by its text, the content of a labelled button or line. */
export function labelled(node: IconNode, text: string, size = 16): Node[] {
  return [icon(node, size), document.createTextNode(text)];
}
