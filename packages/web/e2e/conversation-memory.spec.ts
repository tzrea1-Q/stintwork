// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { deriveAttentionItems, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`inline memory decisions survive refresh at ${width}px ${language}`, async ({
      page,
    }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const stints = [0, 1].map((index) => ({
        ...recoveryStint("resumed"),
        id: `memory-${index}`,
        workItem: item.slug,
        status: "finished" as const,
        startedAt: `2026-10-0${index + 1}T00:00:00Z`,
        endedAt: `2026-10-0${index + 1}T01:00:00Z`,
        checkpointCommit: "a".repeat(40),
      }));
      item.activeStint = null;
      item.stints = stints.map(summarizeStint);
      item.memoryProposals = stints.map((stint, index) => ({
        kind: "memory-proposal" as const,
        id: stint.id,
        workItem: item.slug,
        stintId: stint.id,
        agent: stint.agent,
        ticket: null,
        title: `Memory ${index}`,
        details: "",
        raisedAt: stint.endedAt,
        path: index ? "AGENTS.md" : "GLOSSARY.md",
        diff: `@@ -1 +1 @@\n-old ${index}\n+new ${index} ${"x".repeat(300)}`,
        baseCommit: "base",
        checkpointCommit: "head",
      }));
      snapshot.attentionItems = deriveAttentionItems(snapshot);
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      let socket: import("@playwright/test").WebSocketRoute | undefined;
      await page.routeWebSocket("**/api/live", (live) => {
        socket = live;
        live.send(JSON.stringify(snapshot));
      });
      await page.route("**/api/stints/memory-*", (route) =>
        route.fulfill({
          json: { stint: stints.find((stint) => route.request().url().endsWith(stint.id)) },
        }),
      );
      const decisions: string[] = [];
      await page.route("**/api/work-items/*/memory-proposals/decision", (route) => {
        const { id, status } = route.request().postDataJSON();
        decisions.push(`${id}:${status}`);
        item.memoryProposals = item.memoryProposals?.filter((proposal) => proposal.id !== id);
        snapshot.attentionItems = deriveAttentionItems(snapshot);
        socket?.send(JSON.stringify(snapshot));
        return route.fulfill({ json: {} });
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const segments = page
        .getByRole("region", { name: t.conversation.title })
        .locator(":scope > div > ol > li");
      await expect(segments).toHaveCount(2);
      for (const [index, path] of ["GLOSSARY.md", "AGENTS.md"].entries()) {
        await expect(segments.nth(index).getByRole("heading", { name: path })).toBeVisible();
        await expect(
          segments.nth(index).getByText(t.review.memory.label, { exact: true }),
        ).toBeVisible();
        await expect(segments.nth(index).locator('[data-diff-kind="added"]')).toHaveClass(
          /bg-success-soft/,
        );
        await expect(segments.nth(index).locator('[data-diff-kind="removed"]')).toHaveClass(
          /bg-destructive/,
        );
        const diff = segments.nth(index).getByLabel(t.review.memory.diff(path)).locator("pre");
        expect(await diff.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
          true,
        );
        await expect(segments.nth(index).getByLabel(t.review.memory.diff(path))).toContainText(
          `+new ${index}`,
        );
        await expect(segments.nth(index).getByText(t.review.memory.rejectWarning)).toBeVisible();
        await expect(
          segments.nth(index).getByRole("button", { name: t.review.memory.accept }),
        ).toBeVisible();
        await expect(
          segments.nth(index).getByRole("button", { name: t.review.memory.reject }),
        ).toBeVisible();
      }
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("memory-proposals.png") });
      await segments.nth(0).getByRole("button", { name: t.review.memory.accept }).click();
      await segments.nth(1).getByRole("button", { name: t.review.memory.reject }).click();
      expect(decisions).toEqual(["memory-0:accepted", "memory-1:rejected"]);
      await page.reload();
      await expect(page.getByRole("button", { name: t.review.memory.accept })).toHaveCount(0);
      await expect(page.getByRole("button", { name: t.review.memory.reject })).toHaveCount(0);
    });
  }
}
