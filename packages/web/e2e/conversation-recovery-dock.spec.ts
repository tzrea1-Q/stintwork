// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { deriveAttentionItems, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { stubModelCatalog } from "./support/model-catalog";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const theme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      test(`blocked recovery and ticket handoff ${language} ${width} ${theme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        const labels = t.conversation.closeStage;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: theme });
        await stubLanguagePreference(page, language);
        await stubModelCatalog(page);
        const stage = width === 1024 ? "spec" : width === 768 ? "tickets" : "review";
        const fix = stage === "review" && theme === "dark";
        const active = { ...recoveryStint(), stage, ...(fix ? { kind: "fix" as const } : {}) };
        const snapshot = recoverySnapshot(active);
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = item.column = stage;
        item.hasCloseStageProgress = item.recoveryCleanupBlocked = true;
        if (stage === "review")
          item.reviewRound = { phase: fix ? "fixing" : "reviewing", automatic: true };
        snapshot.attentionItems = deriveAttentionItems(snapshot);
        const writes: string[] = [];
        page.on("request", (request) => {
          if (request.method() === "POST" && /\/api\/(stints|work-items)/.test(request.url()))
            writes.push(new URL(request.url()).pathname);
        });
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/work-items/*/close-stage", (route) =>
          route.fulfill({
            json: {
              proposals: [],
              blockers: ["agent-working", "gate-requirements-unmet"],
              canClose: false,
              recoveryCleanupReason: "PID 123",
              requirements: [
                {
                  id: stage,
                  ready: false,
                  label: { text: "Missing output" },
                  action: { text: "Finish" },
                },
              ],
            },
          }),
        );
        await page.route("**/api/stints/*/recovery/retry", (route) =>
          route.fulfill({ status: 202, json: {} }),
        );
        await page.goto("/?view=pipeline&item=recovery");
        const dock = page.getByRole("region", { name: t.conversation.requests });
        const retry = dock.getByRole("button", { name: labels.retryRecovery });
        await expect(retry).toBeEnabled();
        await dock.getByRole("button", { name: labels.recoveryDetails }).press("Enter");
        await expect(dock.getByText("PID 123")).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("cleanup.png") });
        await retry.press("Enter");
        await expect.poll(() => writes).toEqual([`/api/stints/${active.id}/recovery/retry`]);

        const running = {
          ...recoveryStint("resumed"),
          stage: "implement",
          ticket: 2,
          waiting: false,
        };
        const first = {
          ...running,
          id: "first",
          ticket: 1,
          status: "finished" as const,
          startedAt: "2026-10-26T09:00:00Z",
          endedAt: "2026-10-26T09:30:00Z",
          handoff: {
            stint: "first",
            agent: "codex" as const,
            stoppedAt: "Done",
            unresolved: "Which format? 原文",
            nextStep: "Continue",
          },
        };
        item.stage = item.column = "implement";
        item.activeStint = running;
        item.stints = [summarizeStint(running), summarizeStint(first)];
        item.hasCloseStageProgress = item.recoveryCleanupBlocked = false;
        item.reviewRound = undefined;
        snapshot.attentionItems = deriveAttentionItems(snapshot);
        await page.route("**/api/stints/first", (route) =>
          route.fulfill({ json: { stint: first } }),
        );
        await page.route("**/api/stints/first/handoff-answer", (route) => {
          expect(route.request().postDataJSON()).toEqual({ note: "Markdown" });
          return route.fulfill({ json: {} });
        });
        await page.reload();
        await expect(dock.getByText(t.conversation.requestCount(1, 1))).toHaveCount(0);
        await expect(dock.getByText("Which format? 原文")).toBeVisible();
        await expect(dock.getByRole("button", { name: t.needsYou.markResolved })).toBeDisabled();
        await dock.getByLabel(t.needsYou.developerNote).fill("Markdown");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("handoff.png") });
        await dock.getByRole("button", { name: t.needsYou.saveNote }).press("Enter");
        await expect(dock.getByText("Which format? 原文")).toHaveCount(0);
        const answer = { note: "Markdown", at: "2026-10-26T10:05:00Z" };
        item.stints = [
          summarizeStint(running),
          summarizeStint({ ...first, handoffAnswer: answer }),
        ];
        snapshot.attentionItems = deriveAttentionItems(snapshot);
        await page.reload();
        const history = page.getByRole("region", { name: t.conversation.title, exact: true });
        await history.getByRole("button", { name: t.needsYou.handoffAnswered }).press("Enter");
        await expect(history.getByText(answer.note, { exact: true })).toBeVisible();
        await expect(dock.getByLabel(t.needsYou.developerNote)).toHaveCount(0);
        expect(writes).toEqual([
          `/api/stints/${active.id}/recovery/retry`,
          "/api/stints/first/handoff-answer",
        ]);
      });
