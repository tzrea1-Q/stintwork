// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { mergeStintEvent, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { fixtureEvents } from "./timeline.fixture";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const theme of width === 1440 || width === 390 ? ["light", "dark"] : ["light"]) {
      test(`live progress ${width}px ${language} ${theme}`, async ({ page }, info) => {
        await stubLanguagePreference(page, language);
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 700 });
        await page.addInitScript(
          ({ language, theme }) => {
            localStorage.setItem("stintwork.language", language);
            localStorage.setItem("stintwork.theme", theme);
            localStorage.setItem("stintwork.motion", "full");
          },
          { language, theme },
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const events = fixtureEvents().filter(
          (event) =>
            event.type !== "permission_request" &&
            event.type !== "conversation_state" &&
            event.type !== "developer_message",
        );
        events.push(
          { type: "message", id: "intermediate-meta", text: "Intermediate footer check" },
          { type: "message", id: "terminal-meta", text: "Terminal footer check" },
        );
        const active = {
          ...recoveryStint("resumed"),
          id: "progress-live",
          workItem: item.slug,
          waiting: false,
          currentTurnStartedAt: new Date().toISOString(),
          events: mergeStintEvent(events, {
            type: "tool_call",
            toolCallId: "live-command",
            kind: "execute",
            title: "Run command",
            command: `pnpm test ${"long-content-".repeat(30)}`,
            status: "in_progress",
          }),
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/stints/progress-live", (route) =>
          route.fulfill({
            json: { stint: { ...active, status: "finished", endedAt: "2026-10-26T11:00:00Z" } },
          }),
        );
        let socket: import("@playwright/test").WebSocketRoute | undefined;
        await page.routeWebSocket("**/api/live", (live) => {
          socket = live;
          live.send(JSON.stringify(snapshot));
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        for (const text of ["Intermediate footer check", "Terminal footer check"]) {
          await expect(
            main.locator(".stint-event-message").filter({ hasText: text }).getByRole("button", {
              name: t.timeline.copyMessage,
            }),
          ).toHaveCount(0);
        }
        const activity = main.getByRole("button", {
          name: t.timeline.showRunSteps(1),
          exact: true,
        });
        await expect(activity).toContainText(t.timeline.runningCommand("pnpm"));
        await expect(activity.locator("[title]")).toHaveAttribute(
          "title",
          t.timeline.runningCommand("pnpm"),
        );
        await assertLayout(page);
        const working = main.locator("[data-working-row]");
        await expect(working).toBeVisible();
        expect(
          await working.evaluate((element, runningLabel) => {
            const log = element.closest('[role="log"]');
            const setup = log?.querySelector("details");
            const live = Array.from(log?.querySelectorAll("[data-work-group] > button") ?? []).find(
              (row) => row.textContent?.includes(runningLabel),
            );
            return (
              !!setup &&
              !!live &&
              !!(setup.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) &&
              !!(element.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_FOLLOWING)
            );
          }, t.timeline.runningCommand("pnpm")),
        ).toBe(true);
        await expect(main.locator("[data-conversation-status]")).toHaveCount(0);
        const toggle = activity;
        await toggle.focus();
        await page.keyboard.press("Enter");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await page.keyboard.press("Enter");
        const reply = {
          type: "developer_message" as const,
          id: "live-reply",
          text: "Continue fixture turn",
          delivery: "delivered" as const,
        };
        active.events = mergeStintEvent(active.events, reply);
        socket?.send(
          JSON.stringify({
            type: "stint",
            stintId: active.id,
            workItem: item.slug,
            sequence: 1,
            entry: { type: "event", at: "2026-10-26T10:05:00Z", event: reply },
          }),
        );
        await expect(main.getByText("Continue fixture turn")).toBeVisible();
        await expect(
          main
            .locator(".stint-event-message")
            .filter({ hasText: "Terminal footer check" })
            .getByRole("button", { name: t.timeline.copyMessage }),
        ).toBeVisible();
        const next = {
          type: "tool_call" as const,
          toolCallId: "next",
          kind: "read",
          title: "Read file",
          locations: [{ path: `${active.worktree.path}/README` }],
          status: "in_progress" as const,
        };
        active.events = mergeStintEvent(active.events, next);
        socket?.send(
          JSON.stringify({
            type: "stint",
            stintId: active.id,
            workItem: item.slug,
            sequence: 2,
            entry: { type: "event", at: "2026-10-26T10:05:00Z", event: next },
          }),
        );
        await expect(
          main.getByRole("button", {
            name: t.timeline.showRunSteps(1),
            exact: true,
          }),
        ).toBeVisible();
        expect(
          await working.evaluate((element) => {
            const log = element.closest('[role="log"]');
            const replyRow = Array.from(
              log?.querySelectorAll(".stint-event-developer_message") ?? [],
            ).find((row) => row.textContent?.includes("Continue fixture turn"));
            const live = Array.from(log?.querySelectorAll("[data-work-group] > button") ?? []).find(
              (row) => row.textContent?.includes("README"),
            );
            return (
              !!replyRow &&
              !!live &&
              !!(replyRow.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) &&
              !!(element.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_FOLLOWING)
            );
          }),
        ).toBe(true);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("live-progress.png") });
        item.activeStint = null;
        item.stints = [
          summarizeStint({ ...active, status: "finished", endedAt: "2026-10-26T11:00:00Z" }),
        ];
        await page.reload();
        const terminal = main
          .locator(".stint-event-message")
          .filter({ hasText: "Terminal footer check" });
        await expect(terminal).toBeVisible();
        await terminal.locator("xpath=preceding-sibling::details[1]/summary").click();
        await expect(main.getByText("Latest fixture message")).toBeVisible();
        await expect(
          main
            .locator(".stint-event-message")
            .filter({ hasText: "Latest fixture message" })
            .getByRole("button", { name: t.timeline.copyMessage }),
        ).toHaveCount(0);
        const replayReply = main
          .locator(".stint-event-developer_message")
          .filter({ hasText: "Continue fixture turn" });
        await expect(replayReply).toBeVisible();
        expect(await replayReply.evaluate((element) => element.nextElementSibling?.tagName)).toBe(
          "DETAILS",
        );
        await expect(main.locator("[data-live-activity]")).toHaveCount(0);
        await expect(main.locator("[data-working-row]")).toHaveCount(0);
      });
    }
  }
}
