// SPDX-License-Identifier: Apache-2.0
import { deepStrictEqual } from "node:assert";
import type { Page } from "@playwright/test";

export function collectLayoutIssues({ region = "body", checkDocument = true } = {}): string[] {
  const issues: string[] = [];
  const documentRoot = document.documentElement;
  if (checkDocument && documentRoot.scrollWidth > documentRoot.clientWidth) {
    issues.push(
      `Document horizontal overflow: ${documentRoot.scrollWidth} > ${documentRoot.clientWidth}`,
    );
  }
  const root = document.querySelector(region);
  if (!root) issues.push(`Missing layout region: ${region}`);
  for (const overlay of document.querySelectorAll<HTMLElement>(
    '[data-radix-popper-content-wrapper], [role="dialog"], [role="menu"]',
  )) {
    const bounds = overlay.getBoundingClientRect();
    const style = getComputedStyle(overlay);
    if (
      !bounds.width ||
      !bounds.height ||
      style.visibility === "hidden" ||
      style.display === "none"
    )
      continue;
    if (
      bounds.left < 16 ||
      bounds.top < 16 ||
      bounds.right > window.innerWidth - 16 ||
      bounds.bottom > window.innerHeight - 16
    ) {
      issues.push(`Overlay outside 16px viewport gutter: ${overlay.textContent?.trim()}`);
    }
  }
  const visibleText = (element: HTMLElement) => {
    if (!element.querySelector("[data-layout-decoration]")) return element.textContent;
    const copy = element.cloneNode(true) as HTMLElement;
    for (const child of copy.querySelectorAll("[data-layout-decoration]")) child.remove();
    return copy.textContent;
  };
  for (const element of root
    ? [root as HTMLElement, ...root.querySelectorAll<HTMLElement>("*")]
    : []) {
    if (element.closest("[data-layout-decoration]")) continue;
    const text = visibleText(element)?.replace(/\s+/g, " ").trim();
    const bounds = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (
      !text ||
      !bounds.width ||
      !bounds.height ||
      style.visibility === "hidden" ||
      style.display === "none" ||
      element.closest(".sr-only")
    )
      continue;
    const marked = element.closest<HTMLElement>("[data-truncate]");
    const fullText = marked && visibleText(marked)?.replace(/\s+/g, " ").trim();
    const deliberate =
      !!marked && !!fullText && marked.title.replace(/\s+/g, " ").includes(fullText);
    if (element.hasAttribute("data-truncate") && !deliberate)
      issues.push(`Truncation marker missing full title: ${text}`);
    const clips = (overflow: string) => overflow === "hidden" || overflow === "clip";
    const clipped = () =>
      (clips(style.overflowX || style.overflow) && element.scrollWidth > element.clientWidth) ||
      (clips(style.overflowY || style.overflow) && element.scrollHeight > element.clientHeight);
    if (!deliberate && clipped()) {
      // Visually hidden descendants can extend a positioned ancestor's scroll bounds.
      const hidden = [...element.querySelectorAll<HTMLElement>(".sr-only")]
        .filter((node) => {
          const hiddenStyle = getComputedStyle(node);
          return (
            hiddenStyle.position === "absolute" &&
            hiddenStyle.width === "1px" &&
            hiddenStyle.height === "1px" &&
            clips(hiddenStyle.overflow)
          );
        })
        .map((node) => ({
          node,
          display: node.style.getPropertyValue("display"),
          priority: node.style.getPropertyPriority("display"),
        }));
      try {
        for (const { node } of hidden) node.style.setProperty("display", "none", "important");
        if (clipped()) issues.push(`Clipped text without full-text truncation marker: ${text}`);
      } finally {
        for (const { node, display, priority } of hidden) {
          if (display) node.style.setProperty("display", display, priority);
          else node.style.removeProperty("display");
        }
      }
    }
  }
  return issues;
}

export async function assertLayout(
  page: Page,
  options?: Parameters<typeof collectLayoutIssues>[0],
) {
  // Motion layout animations move elements with transforms for a few frames; measure once settled.
  let issues: string[] = [];
  for (let attempt = 0; attempt < 20; attempt++) {
    issues = await page.evaluate(collectLayoutIssues, options);
    if (!issues.length) return;
    await page.waitForTimeout(100);
  }
  deepStrictEqual(issues, []);
}
