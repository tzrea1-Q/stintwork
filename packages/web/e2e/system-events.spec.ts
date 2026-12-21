// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { stubModelCatalog } from "./support/model-catalog";

for (const width of [1440, 1024, 768, 390, 360]) {
  for (const scheme of width === 1440 || width === 390
    ? (["light", "dark"] as const)
    : (["light"] as const)) {
    test(`system events and language switch ${width}px ${scheme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      const preferences = await stubLanguagePreference(page, "en");
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET" && /\/api\/(stints|work-items)/.test(request.url()))
          writes.push(request.url());
      });
      await stubModelCatalog(page);
      const path = `docs/${"原文-unbroken".repeat(45)}.md`;
      const error = `EACCES ${path}`;
      const previous = recoveryStint("fallback");
      previous.id = "previous";
      previous.status = "interrupted";
      previous.endedAt = "2026-10-26T10:04:00Z";
      previous.recovery.reason = en.coreText["recovery.legacy"];
      previous.error = `Could not resume stint: ${previous.recovery.reason}\nCheckpoint failed: ${error}`;
      previous.checkpointWarnings = [{ path, excluded: true, reasons: ["large-file"] }];
      const active = recoveryStint("resumed");
      active.startedAt = "2026-10-26T11:04:00Z";
      active.cause = { stage: "do", commit: "base", modelFallback: path, model: "New model" };
      active.waiting = true;
      const request = recoveryPermission("live");
      active.events = [
        { type: "developer_message", id: "reply", text: "Keep these examples 原文" },
        request,
        {
          ...request,
          type: "permission",
          decision: { outcome: "failed", reason: "Permission could not be decided." },
        },
        { type: "other", kind: "legacy_notice", update: { text: "external output 原文" } },
      ];
      const snapshot = recoverySnapshot(active);
      const item = snapshot.workItems[0];
      item.stints.push(summarizeStint(previous));
      item.reviewDecisions = [
        {
          id: `memory-proposal:${JSON.stringify([previous.id, path])}`,
          kind: "memory-proposal",
          status: "rejected",
          by: "Developer",
          at: previous.endedAt,
          reason: "Keep my version 原文",
        },
      ];
      item.stages.review = {
        approved: {
          by: "Dev",
          at: "2026-10-26T09:00:00Z",
          commit: "abc",
          failedChecks: { reason: "Override 原文", checks: [{ name: path, commit: "failed-sha" }] },
        },
      };
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => {
        socket.send(JSON.stringify(snapshot));
        socket.send(
          JSON.stringify({
            type: "stint",
            stintId: active.id,
            workItem: item.slug,
            sequence: 1,
            entry: {
              type: "event",
              at: "2026-10-26T11:05:00Z",
              event: { type: "message_delta", id: "update", text: "Live answer 原文" },
            },
          }),
        );
      });
      await page.route("**/api/stints/previous", (route) =>
        route.fulfill({ json: { stint: previous } }),
      );
      await page.goto("/?view=pipeline&item=recovery");
      for (const t of [en, zhCN]) {
        if (t === zhCN) {
          await page.getByRole("button", { name: en.topBar.settings }).click();
          await page
            .getByRole("group", { name: en.topBar.language })
            .getByRole("menuitemradio", { name: t.topBar.languages["zh-CN"] })
            .click();
        }
        const history = page.getByRole("region", { name: t.conversation.title, exact: true });
        const logs = history.getByRole("log", { name: t.stints.messages });
        await expect(logs).toHaveCount(2);
        await expect(logs.first().getByText("Agent content 原文")).toHaveCount(1);
        await expect(logs.last().getByText("Live answer 原文")).toHaveCount(1);
        await expect(logs.last().getByText("Keep these examples 原文")).toHaveCount(1);
        await expect(logs.last()).toHaveAttribute("aria-live", "polite");
        await expect(page.getByRole("main", { name: item.title })).toBeVisible();
        const brief = logs
          .last()
          .getByRole("button", { name: t.conversation.stageBrief(t.workflows.quick.stages.do) });
        await brief.press("Enter");
        expect(await logs.last().locator("pre").textContent()).toBe(active.brief.prompt);
        await brief.press("Space");
        const copy = t.conversation.event;
        const rows = history
          .locator("summary")
          .filter({ has: page.locator("[data-system-event]") });
        await expect(rows.filter({ hasText: copy.resumeFailed })).toHaveCount(1);
        await expect(page.getByRole("menu")).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        const latest = page.getByRole("button", { name: t.timeline.latest });
        if (await latest.isVisible()) await latest.click();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath(t === en ? "en.png" : "zh.png") });
        for (const [label, detail] of [
          [t.conversation.closeStage.failedChecksApproved, "failed-sha"],
          [copy.resumeFailed, t.coreText["recovery.legacy"]],
          [copy.checkpointFailed, error],
          [t.conversation.rejectedMemory, "Keep my version 原文"],
          [copy.fallback, path],
          [copy.permissionFailed, t.coreText["permission.undecided"]],
          [copy.unknown, "external output 原文"],
        ]) {
          const row = rows.filter({ hasText: label });
          await expect(row).toHaveCount(1);
          if (label !== t.conversation.rejectedMemory)
            await expect(row.getByRole("img", { name: copy.warning })).toBeVisible();
          await row.focus();
          await page.keyboard.press("Enter");
          await expect(row).toBeFocused();
          await expect(row.locator("..")).toContainText(detail);
          await expect(row).toHaveAttribute("aria-expanded", "true");
          await assertLayout(page);
          if (label === copy.checkpointFailed)
            await page.screenshot({
              path: info.outputPath(t === en ? "error-en.png" : "error-zh.png"),
            });
          await page.keyboard.press("Space");
          await expect(row).toHaveAttribute("aria-expanded", "false");
        }
        expect(
          await rows.evaluateAll((elements) =>
            elements
              .filter(
                (el) => el.scrollWidth > el.clientWidth || el.getBoundingClientRect().height > 28,
              )
              .map((el) => el.textContent),
          ),
        ).toEqual([]);
        expect(await history.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      }
      expect(preferences).toEqual([{ language: "zh-CN" }]);
      expect(writes).toEqual([]);
    });
  }
}
