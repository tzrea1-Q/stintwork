// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { collectLayoutIssues } from "../e2e/layout-check";

test("ignores only hidden text contributing to an ancestor's overflow", () => {
  document.body.innerHTML =
    '<main style="overflow:hidden"><h3 class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden">Hidden heading</h3><p>Visible content</p></main>';
  const main = document.querySelector("main") as HTMLElement;
  const hidden = main.querySelector("h3") as HTMLElement;
  for (const node of [document.body, main, hidden, main.querySelector("p") as HTMLElement])
    node.getBoundingClientRect = () => ({ width: 100, height: 100 }) as DOMRect;
  Object.defineProperties(main, {
    clientWidth: { configurable: true, value: 100 },
    clientHeight: { configurable: true, value: 100 },
    scrollWidth: { configurable: true, get: () => (hidden.style.display === "none" ? 100 : 101) },
    scrollHeight: { configurable: true, value: 100 },
  });
  expect(collectLayoutIssues({ region: "main", checkDocument: false })).toEqual([]);
  expect(hidden.style.display).toBe("");
  Object.defineProperty(main, "scrollHeight", { configurable: true, value: 110 });
  expect(collectLayoutIssues({ region: "main", checkDocument: false })).toContain(
    "Clipped text without full-text truncation marker: Hidden headingVisible content",
  );
  document.body.innerHTML = "";
});
