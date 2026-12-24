// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { checksLine, openChecksLine } from "./support/checks-line";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`checks before live output ${language} ${width}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await stubLanguagePreference(page, language);
      const snapshot = recoverySnapshot();
      const item = snapshot.workItems[0];
      const running = {
        ...recoveryStint("resumed"),
        startedAt: "2026-10-26T12:00:00Z",
        events: Array.from({ length: 60 }, (_, i) => ({
          type: "message" as const,
          id: `initial-${i}`,
          text: `Initial output ${i}`,
        })),
      };
      item.activeStint = running;
      item.stints = [summarizeStint(running)];
      const commit = "a".repeat(40);
      item.headCommit = commit;
      item.checks = Array.from({ length: 5 }, (_, i) => ({
        name: `Check ${i + 1}`,
        executionId: "checks",
        command: `check-${i + 1}`,
        status: "failed" as const,
        commit,
        durationMs: 1000,
        outputExcerpt: `Failure ${i + 1}`,
      }));
      item.checks[0] = {
        ...item.checks[0],
        status: "not-run",
        notRun: "command-missing",
        missingCommand: "pnpm",
      };
      item.latestCheckExecution = {
        id: "checks",
        workItem: item.slug,
        commit,
        startedAt: "2026-10-26T11:00:00Z",
        endedAt: "2026-10-26T11:00:05Z",
        results: item.checks,
      };
      let live: WebSocketRoute | undefined;
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => {
        live = socket;
        socket.send(JSON.stringify(snapshot));
      });
      await page.goto("/?view=pipeline&item=recovery");
      const conversation = page.getByRole("region", { name: t.conversation.title });
      await expect
        .poll(() => conversation.evaluate((element) => element.scrollHeight > element.clientHeight))
        .toBe(true);
      const row = checksLine(conversation);
      await expect(row).toHaveAttribute("aria-expanded", "false");
      if (width === 1440) expect((await row.boundingBox())?.height).toBeLessThanOrEqual(48);
      for (let i = 1; i <= 6; i++) {
        live?.send(
          JSON.stringify({
            type: "stint",
            stintId: running.id,
            workItem: item.slug,
            sequence: i,
            entry: {
              type: "event",
              at: "2026-10-26T12:03:00Z",
              event: { type: "message_delta", id: `stream-${i}`, text: `Streaming output ${i}` },
            },
          }),
        );
        const output = conversation.getByText(`Streaming output ${i}`, { exact: true });
        await expect(output).toBeVisible();
        await expect
          .poll(async () => {
            const bounds = await conversation.boundingBox();
            const line = await output.boundingBox();
            return (
              !!bounds &&
              !!line &&
              line.y >= bounds.y &&
              line.y + line.height <= bounds.y + bounds.height
            );
          })
          .toBe(true);
      }
      await page.screenshot({ path: info.outputPath("collapsed.png") });
      const list = await openChecksLine(conversation, t.review.checks.latest);
      await expect(list.locator(":scope > li")).toHaveCount(5);
      await expect(list).toContainText(t.review.checks.commandMissing("pnpm"));
      await page.screenshot({ path: info.outputPath("opened.png") });
    });
    test(`checks after ended stint ${language} ${width}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await stubLanguagePreference(page, language);
      const snapshot = recoverySnapshot();
      const item = snapshot.workItems[0];
      const stint = {
        ...recoveryStint("resumed"),
        status: "finished" as const,
        endedAt: "2026-10-26T10:01:00Z",
      };
      item.activeStint = null;
      item.stints = [summarizeStint(stint)];
      const commit = "a".repeat(40);
      item.headCommit = commit;
      const result = {
        name: "test",
        executionId: "checks",
        command: "test",
        status: "running" as const,
        commit,
        durationMs: 0,
        outputExcerpt: "",
      };
      item.latestCheckExecution = {
        id: "checks",
        workItem: item.slug,
        commit,
        startedAt: "2026-10-26T11:00:00Z",
        endedAt: null,
        results: [result],
      };
      item.checkExecution = item.latestCheckExecution;
      let live: WebSocketRoute | undefined;
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => {
        live = socket;
        socket.send(JSON.stringify(snapshot));
      });
      await page.goto("/?view=pipeline&item=recovery");
      const row = checksLine(page.getByRole("region", { name: t.conversation.title }));
      await expect(row).toContainText(t.review.checks.lineRunning(0, 1, "test"));
      expect((await row.boundingBox())?.height).toBeLessThanOrEqual(48);
      item.latestCheckExecution = {
        ...item.latestCheckExecution,
        endedAt: "2026-10-26T11:00:01Z",
        results: [{ ...result, status: "passed" }],
      };
      item.checkExecution = null;
      live?.send(JSON.stringify(snapshot));
      await expect(row).toContainText(t.review.checks.linePassed(1, 1));
      expect((await row.boundingBox())?.height).toBeLessThanOrEqual(48);
    });
  }
}
