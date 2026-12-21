// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { deriveAttentionItems, summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 768, 390])
    for (const theme of width === 768 ? ["light"] : ["light", "dark"])
      test(`conflict resolution requests ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        const snapshot = recoverySnapshot();
        snapshot.agents = [codexProfile];
        snapshot.branch = "main";
        snapshot.hasGithubRemote = false;
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "ship";
        item.column = "ship";
        item.activeStint = null;
        item.stints = [];
        item.conflictResolutionAgent = "codex";
        const mainCommit = "a".repeat(40);
        const cause = {
          stage: "review",
          commit: "b".repeat(40),
          reviewNote: "review:conflict",
          mergeConflicts: {
            mainBranch: "main",
            mainCommit,
            paths: ["src/first.ts", "src/second.ts"],
          },
        };
        const running = {
          ...recoveryStint("resumed"),
          stage: "review",
          kind: "fix" as const,
          cause,
          recovery: undefined,
        };
        let socket: WebSocketRoute | undefined;
        const send = () => {
          snapshot.attentionItems = deriveAttentionItems(snapshot);
          socket?.send(JSON.stringify(snapshot));
        };
        const runningState = () => {
          item.stage = "review";
          item.column = "review";
          item.activeStint = running;
          item.stints = [summarizeStint(running)];
          item.conflictMerge = { mainBranch: "main", mainCommit, unresolved: ["src/second.ts"] };
          item.reviewRound = {
            phase: "fixing",
            automatic: false,
            mergeConflicts: { mainBranch: "main", files: cause.mergeConflicts.paths },
          };
          send();
        };
        const leftovers = () => {
          item.activeStint = null;
          item.stints = [
            summarizeStint({ ...running, status: "failed", endedAt: "2026-12-21T12:00:00Z" }),
          ];
          item.reviewRound = { phase: "waiting", automatic: false, reason: "merge-unresolved" };
          send();
        };
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          send();
        });
        const calls: string[] = [];
        await page.route("**/api/work-items/**", (route) => {
          const action = route.request().url().split("/").at(-1) ?? "";
          if (route.request().method() === "POST") calls.push(action);
          if (action === "merge-local")
            return route.fulfill({
              status: 409,
              json: {
                reason: "There are merge conflicts with the main branch.",
                reasonMessage: { code: "ship.conflicts" },
                conflicts: cause.mergeConflicts.paths,
              },
            });
          if (action === "resolve-conflicts" || action === "continue") {
            runningState();
            return route.fulfill({
              json: { stage: "review", stageName: "Review", state: "starting" },
            });
          }
          if (action === "discard") {
            item.stage = "ship";
            item.column = "ship";
            item.activeStint = null;
            item.stints = [];
            item.conflictMerge = undefined;
            item.reviewRound = undefined;
            send();
            return route.fulfill({ json: { state: "discarded" } });
          }
          return route.fulfill({ status: 404, json: {} });
        });
        await page.goto("/?view=pipeline&item=recovery");
        const dock = page.getByRole("region", { name: t.conversation.requests });
        await dock.getByRole("button", { name: t.review.ship.local, exact: true }).click();
        const conflicts = dock.getByRole("region", { name: t.review.ship.conflicts });
        await expect(conflicts).toContainText("src/first.ts");
        await expect(
          dock.getByRole("button", { name: t.review.ship.local, exact: true }),
        ).toHaveCount(0);
        await assertLayout(page);
        await expect(
          conflicts.getByRole("button", { name: t.review.ship.resolveConflicts("Codex") }),
        ).toBeFocused();
        await page.screenshot({ path: info.outputPath("conflicts.png") });
        await conflicts
          .getByRole("button", { name: t.review.ship.resolveConflicts("Codex") })
          .click();
        await expect(dock).toContainText(
          t.conversation.reviewRound.resolvingConflicts(2, "main", "Codex"),
        );
        await expect(
          page.getByRole("button", {
            name: t.conversation.startStage(language === "en" ? "Review" : "审查"),
            exact: true,
          }),
        ).toHaveCount(0);
        const banner = dock.locator('[data-slot="composer-banner-attachment"]').last();
        const composer = page
          .locator("fieldset")
          .filter({ has: page.locator("[data-composer-reply]") });
        await expect
          .poll(async () => {
            const a = await banner.boundingBox();
            const b = await composer.boundingBox();
            return a && b ? Math.abs(a.y + a.height - b.y) : Infinity;
          })
          .toBeLessThanOrEqual(2);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("running.png") });
        leftovers();
        const pending = dock.getByRole("region", { name: t.review.ship.conflicts });
        await expect(pending).toContainText("src/second.ts");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("leftovers.png") });
        await pending
          .getByRole("button", { name: t.review.ship.conflictContinue("Codex") })
          .click();
        await expect(dock).toContainText(
          t.conversation.reviewRound.resolvingConflicts(2, "main", "Codex"),
        );
        leftovers();
        const discard = pending.getByRole("button", { name: t.review.ship.conflictDiscard });
        await discard.click();
        const dialog = page.getByRole("dialog", { name: t.review.ship.conflictDiscard });
        await expect(dialog).toContainText(t.review.ship.conflictDiscardWarning);
        await dialog.evaluate(async (element) => {
          await Promise.all(
            element
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished.catch(() => {})),
          );
        });
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("discard.png") });
        await page.keyboard.press("Escape");
        await expect(discard).toBeFocused();
        await discard.click();
        await dialog.getByRole("button", { name: t.review.ship.conflictDiscard }).click();
        await expect(
          dock.getByRole("button", { name: t.review.ship.local, exact: true }),
        ).toBeVisible();
        expect(calls).toEqual(["merge-local", "resolve-conflicts", "continue", "discard"]);
      });
