// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";
import { assertLayout } from "./layout-check";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const theme of ["light", "dark"] as const) {
      test(`cleanup retry ${language} ${width} ${theme}`, async ({ page }) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: theme });
        await stubLanguagePreference(page, language);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "clarify";
        item.column = "clarify";
        const stint = { ...active, stage: "clarify", ticket: null, finishing: true, events: [] };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        item.hasCloseStageProgress = true;
        const progress = {
          decisions: {},
          unresolvedConfirmed: false,
          steps: [
            { id: "handoff", status: "failed", error: "cleanup-blocked" },
            { id: "checkpoint", status: "pending" },
            { id: "memory", status: "pending" },
            { id: "approval", status: "pending" },
          ],
        };
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/stints/large-live", (route) => route.fulfill({ json: { stint } }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        let posts = 0;
        await page.route("**/api/work-items/*/close-stage", (route) => {
          if (route.request().method() === "POST") {
            posts++;
            if (posts === 1)
              return route.fulfill({
                status: 409,
                json: {
                  code: "cleanup-blocked",
                  cleanupReason: "Live possible writer: PID 456 (shell)",
                  progress,
                },
              });
            return route.fulfill({ json: { stage: "spec" } });
          }
          return route.fulfill({
            json: {
              stage: "clarify",
              nextStage: "spec",
              blockers: [],
              proposals: [],
              unresolved: null,
              progress,
              cleanupReason: "Live possible writer: PID 123 (tool)",
            },
          });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const card = page.getByRole("region", {
          name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
        });
        await expect(card.getByRole("alert")).toContainText(
          t.conversation.closeStage.cleanupBlocked,
        );
        await expect(card.getByRole("alert")).toContainText("PID 123 (tool)");
        await card.getByRole("button", { name: t.conversation.closeStage.retry }).click();
        await expect(card.getByRole("alert")).toContainText("PID 456 (shell)");
        await card.getByRole("button", { name: t.conversation.closeStage.retry }).click();
        await expect.poll(() => posts).toBe(2);
        await expect(card).toHaveCount(0);
      });
      test(`startup recovery retry ${language} ${width} ${theme}`, async ({ page }) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: theme });
        await stubLanguagePreference(page, language);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "clarify";
        item.column = "clarify";
        const stint = { ...active, stage: "clarify", ticket: null, finishing: true, events: [] };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        item.hasCloseStageProgress = true;
        item.recoveryCleanupBlocked = true;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/stints/large-live", (route) => route.fulfill({ json: { stint } }));
        let socket: WebSocketRoute | undefined;
        await page.routeWebSocket("**/api/live", (live) => {
          socket = live;
          live.send(JSON.stringify(snapshot));
        });
        let retried = false;
        let ended = false;
        let closePosts = 0;
        await page.route("**/api/stints/large-live/recovery/retry", (route) => {
          retried = true;
          return route.fulfill({ status: 202, json: { status: "recovering" } });
        });
        await page.route("**/api/work-items/*/close-stage", (route) => {
          if (route.request().method() === "POST") closePosts++;
          return route.fulfill({
            json: {
              stage: "clarify",
              nextStage: "spec",
              blockers: retried ? (ended ? [] : ["agent-working"]) : ["agent-working"],
              canClose: ended,
              proposals: [],
              unresolved: null,
              progress: {
                decisions: {},
                unresolvedConfirmed: false,
                steps: [
                  { id: "handoff", status: "failed", error: "finish-in-progress" },
                  { id: "checkpoint", status: "pending" },
                  { id: "memory", status: "pending" },
                  { id: "approval", status: "pending" },
                ],
              },
              ...(!retried ? { recoveryCleanupReason: "Inspection failed" } : {}),
            },
          });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const card = page.getByRole("region", {
          name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
        });
        await expect(card.getByRole("alert")).toContainText(
          t.conversation.closeStage.recoveryCleanupBlocked,
        );
        await expect(card.getByText("Inspection failed")).toBeHidden();
        await expect(page.getByRole("button", { name: t.conversation.stopTurn })).toHaveCount(0);
        await expect(page.getByText(t.conversation.finishing)).toHaveCount(0);
        await expect(card.locator("[data-close-progress]")).toHaveCount(0);
        await assertLayout(page);
        await card.getByRole("button", { name: t.conversation.closeStage.retryRecovery }).click();
        await expect.poll(() => retried).toBe(true);
        await expect(card.getByText(t.conversation.closeStage.working)).toBeVisible();
        ended = true;
        item.activeStint = null;
        item.recoveryCleanupBlocked = false;
        item.stints[0].status = "finished";
        item.stints[0].checkpointCommit = "checkpoint";
        socket?.send(JSON.stringify(snapshot));
        await expect(
          card.getByRole("button", {
            name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
          }),
        ).toBeEnabled();
        await expect(card.getByText(t.conversation.closeStage.handoffFailed)).toHaveCount(0);
        await assertLayout(page);
        expect(closePosts).toBe(0);
      });
    }
  }
}
