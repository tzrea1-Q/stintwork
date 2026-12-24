// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const [width, theme] of [
    [1440, "light"],
    [1440, "dark"],
    [1024, "light"],
    [768, "light"],
    [390, "light"],
    [390, "dark"],
  ] as const) {
    for (const gate of ["tickets", "spec"] as const) {
      if (gate === "spec" && (width === 1024 || width === 768 || theme === "dark")) continue;
      test(`${gate} output ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        const stint = {
          ...recoveryStint("resumed"),
          stage: gate,
          ticket: null,
          waiting: true,
          events: [
            {
              id: "m1",
              type: "message" as const,
              at: "2026-12-21T10:00:00Z",
              text: "All tickets are written and checked.",
            },
          ],
        };
        const snapshot = recoverySnapshot(stint);
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = item.column = gate;
        item.stints = [summarizeStint(stint)];
        item.spec = {
          path: "spec.md",
          text: "# Proposed solution\n\n## Solution\nThe first paragraph describes the solution.",
        };
        if (gate === "tickets")
          item.nextStageStart = { stage: "implement", ticket: 1, agent: "codex", willStart: true };
        item.tickets = Array.from({ length: 12 }, (_, i) => ({
          number: i + 1,
          slug: `ticket-${i + 1}`,
          title: i === 0 ? "Very long title ".repeat(12) : `Ticket ${i + 1}`,
          status: i === 3 ? "cancelled" : "ready-for-agent",
          resolved: i === 3,
          blockedBy: i === 4 ? [1, 2] : [],
          blocked: i === 4,
          comments: [],
          body: `# ${i + 1} — Ticket\nStatus: ready-for-agent\nBlocked by: none\n\n${i === 2 ? "## Other" : "## What to build"}\nTicket body ${i + 1}.`,
          path: `issues/${i + 1}.md`,
        }));
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/work-items/**", (route) =>
          route.fulfill({ json: { blockers: [], proposals: [], unresolved: null } }),
        );
        await page.goto("/?view=pipeline&item=recovery");
        const dock = page.getByRole("region", { name: t.conversation.requests });
        await expect(dock.getByRole("button", { name: t.conversation.nextRequest })).toHaveCount(0);
        await expect(page.locator("[data-composer-reply]")).toBeInViewport();
        await expect(dock.getByRole("button", { name: /Approve|批准/ }).first()).toBeInViewport();
        if (gate === "tickets") {
          const row = dock.getByRole("button", { name: /Very long title/ });
          await expect(row).toHaveAttribute("aria-expanded", "false");
          await expect(
            dock.getByRole("list", { name: t.stints.tickets }).locator("> li"),
          ).toHaveCount(12);
          await expect(dock).toContainText(t.conversation.gateOutput.blockedBy("01, 02"));
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath("tickets.png") });
          await row.click({ trial: true });
          await row.focus();
          await page.keyboard.press("Enter");
          await expect(row).toHaveAttribute("aria-expanded", "true");
          await expect(
            dock.getByRole("listitem").first().getByRole("paragraph").getByText("Ticket body 1."),
          ).toBeVisible();
          await page.screenshot({ path: info.outputPath("ticket-open.png") });
          await dock.getByRole("button", { name: /Ticket 12/ }).scrollIntoViewIfNeeded();
          await expect(dock.getByRole("button", { name: /Ticket 12/ })).toBeInViewport({
            ratio: 1,
          });
          const approve = dock.getByRole("button", { name: /Approve|批准/ }).first();
          await expect(approve).toBeInViewport({ ratio: 1 });
          await approve.click({ trial: true });
          await dock.getByRole("button", { name: /Ticket 12/ }).click({ trial: true });
          await expect(
            dock.getByRole("radiogroup", { name: t.conversation.nextStart.scopeLabel }),
          ).toBeInViewport();
          await page.screenshot({ path: info.outputPath("tickets-end.png") });
        } else {
          await expect(dock.getByText("The first paragraph describes the solution.")).toBeVisible();
          await page.screenshot({ path: info.outputPath("spec.png") });
        }
        await assertLayout(page);
      });
    }
  }
}
