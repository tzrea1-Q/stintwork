// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { deriveAttentionItems, type PullRequest } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { assertShipLayout } from "./ship-layout";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const theme of ["light", "dark"])
      test(`recovery and GitHub Ship requests ${language} ${width} ${theme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        const labels = t.review.ship;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        const snapshot = recoverySnapshot();
        snapshot.agents = [codexProfile];
        snapshot.branch = "release/原文";
        const item = snapshot.workItems[0];
        item.activeStint = null;
        item.stints = [];
        item.nextStart = {
          workItem: item.slug,
          cause: { stage: "do", commit: "abc", create: true },
          targetStage: "do",
          agent: "codex",
          settings: { permissionLevel: "ask", model: "fixture-model" },
          startId: "first",
          attempts: [{ id: "failed" }],
          state: "blocked",
          lastFailure: { code: "login-required" },
        };
        item.memoryProposals = [
          {
            kind: "memory-proposal",
            id: "proposal",
            workItem: item.slug,
            ticket: null,
            stintId: "earlier",
            agent: "codex",
            title: "Proposal",
            details: "Keep the names 原文",
            raisedAt: "2026-10-01T00:00:00Z",
            path: "GLOSSARY.md",
            diff: "+change",
            baseCommit: "base",
            checkpointCommit: "head",
          },
        ];
        snapshot.workItems.push({
          ...item,
          slug: "other",
          title: "Another item",
          stage: "ship",
          column: "ship",
          memoryProposals: [],
          nextStart: undefined,
        });
        snapshot.attentionItems = deriveAttentionItems(snapshot);
        let socket: WebSocketRoute | undefined;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          connection.send(JSON.stringify(snapshot));
        });
        const calls: string[] = [];
        const pr: PullRequest = {
          number: 42,
          repo: "owner/project",
          branch: "stintwork/recovery",
          base: snapshot.branch,
          headCommit: "b".repeat(40),
          remote: "origin",
          remoteUrl: "https://example.com/project",
          url: "https://example.com/project/pull/42",
        };
        const error = "provider: unavailable 原文";
        await page.route("**/api/work-items/**", (route) => {
          const req = route.request();
          const action = req.url().split("/").at(-1) ?? "";
          if (req.method() === "POST") calls.push(action);
          switch (action) {
            case "retry":
              expect(req.postDataJSON()).toEqual({});
              if (calls.length === 1)
                return route.fulfill({
                  status: 409,
                  json: { code: "preparation-failed", reason: error },
                });
              if (!item.nextStart) throw new Error("Missing intent");
              item.nextStart = {
                ...item.nextStart,
                state: "starting",
                attempts: [{ id: "retry" }],
              };
              socket?.send(JSON.stringify(snapshot));
              return route.fulfill({ status: 202, json: {} });
            case "preview-pr":
              return route.fulfill({
                json: {
                  preview: {
                    ...pr,
                    title: "Keep 原文",
                    body: "Project body 原文",
                    confirmation: "explicit",
                  },
                },
              });
            case "open-pr":
              expect(req.postDataJSON()).toEqual({ confirmation: "explicit" });
              item.pullRequest = pr;
              socket?.send(JSON.stringify(snapshot));
              return route.fulfill({ json: { pullRequest: pr } });
            case "pr-checks":
              item.pullRequestChecks = {
                number: pr.number,
                headCommit: pr.headCommit,
                state: "OPEN",
                fetchedAt: "2026-12-18T10:00:00Z",
                checks: [{ name: "build 原文", bucket: "pass", link: "" }],
              };
              socket?.send(JSON.stringify(snapshot));
              return route.fulfill({ json: { checks: item.pullRequestChecks } });
            case "preview-merge-pr":
              return route.fulfill({ json: { mergeMethod: "squash" } });
            case "merge-pr":
              expect(req.postDataJSON()).toEqual({ mergeMethod: "squash" });
              item.merged = {
                pr: "42",
                at: "2026-12-18T10:01:00Z",
                commit: "c".repeat(40),
                method: "squash",
              };
              return route.fulfill({ json: { merged: item.merged } });
            default:
              return route.fulfill({ status: 404, json: {} });
          }
        });
        await page.goto("/?view=pipeline&item=recovery");
        const dock = page.getByRole("region", { name: t.conversation.requests });
        const button = (name: string) => dock.getByRole("button", { name, exact: true });
        const count = (i: number, total: number) =>
          dock.getByRole("status", { name: t.conversation.requestCount(i, total) });
        await expect(count(1, 2)).toBeVisible();
        await expect(dock).toContainText(
          codexProfile.capabilities.authenticationRequired.loginCommand,
        );
        await expect(dock).toContainText("fixture-model");
        await expect(dock).toContainText(t.stints.permissionLevels.ask);
        await button(t.conversation.nextRequest).hover();
        await expect(page.getByRole("tooltip")).toHaveText(t.conversation.nextRequest);
        await button(t.conversation.nextRequest).press("Enter");
        await expect(count(2, 2)).toBeVisible();
        await expect(dock.getByText("GLOSSARY.md")).toBeVisible();
        await expect(button(t.conversation.nextStart.retry)).toHaveCount(0);
        const needs = page.locator("#needs-you-trigger");
        await expect(needs).toHaveAccessibleName(`${t.topBar.needsYou} 3`);
        await needs.click();
        const queue = page.locator(".needs-you-queue");
        await expect(queue.locator('[data-attention-kind="ship"]')).toContainText(labels.ship);
        await queue.locator('[data-attention-kind="recovery"] button').click();
        await expect(dock).toBeFocused();
        expect(calls).toEqual([]);
        const retry = button(t.conversation.nextStart.retry);
        await retry.click();
        await expect(dock.getByRole("alert")).toContainText(t.conversation.nextStart.retryFailed);
        await expect(dock.getByRole("alert")).toContainText(error);
        await expect(retry).toBeFocused();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("retry.png") });
        await retry.click();
        await expect(count(1, 1)).toHaveCount(0);
        await page.reload();
        await expect(count(1, 1)).toHaveCount(0);
        await expect(retry).toHaveCount(0);
        expect(calls).toEqual(["retry", "retry"]);

        item.nextStart = undefined;
        item.stage = "ship";
        item.column = "ship";
        item.headCommit = pr.headCommit;
        const reviewed = "a".repeat(40);
        item.stages.review = {
          approved: { commit: reviewed, at: "2026-12-18T09:00:00Z", by: "Developer" },
        };
        item.evidenceChangedPaths = { [reviewed]: [".scratch/recovery/workflow.yaml"] };
        socket?.send(JSON.stringify(snapshot));
        await expect(count(1, 2)).toBeVisible();
        await button(t.conversation.nextRequest).click();
        await expect(button(labels.openPr)).toBeDisabled();
        await expect(button(labels.moreWays)).toBeDisabled();
        await expect(dock).toContainText(reviewed.slice(0, 7));
        await expect(dock).toContainText(pr.base);
        item.memoryProposals = [];
        snapshot.attentionItems = deriveAttentionItems(snapshot);
        socket?.send(JSON.stringify(snapshot));
        await expect(count(1, 1)).toHaveCount(0);
        expect(calls).toEqual(["retry", "retry"]);
        const ship = dock.getByRole("region", { name: labels.label });
        await assertShipLayout(page, ship, labels.openPr, labels.moreWays, info);
        await page.keyboard.press("Escape");
        await button(labels.openPr).click();
        const publishing = page.getByRole("dialog", { name: labels.confirmPublishing });
        await expect(publishing).toContainText("Project body 原文");
        await publishing.getByRole("button", { name: labels.confirmPush }).click();
        const merge = button(labels.mergePr);
        await expect(merge).toBeDisabled();
        await button(t.review.pr.refresh).click();
        await expect(merge).toBeEnabled();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("github-checks.png") });
        await merge.press("Enter");
        const confirmation = page.getByRole("dialog", { name: labels.confirmMerge });
        await expect(confirmation).toContainText(pr.base);
        await page.keyboard.press("Escape");
        await expect(merge).toBeFocused();
        expect(calls).not.toContain("merge-pr");
        await merge.press("Enter");
        await expect(confirmation).toHaveCSS("opacity", "1");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("github-confirm.png") });
        await confirmation.getByRole("button", { name: labels.confirmMethod("squash") }).click();
        await expect(dock).toContainText(labels.shippedAt(42, "c".repeat(40)));
        await page.reload();
        await expect(dock).toHaveCount(0);
        await expect(page.getByText(t.conversation.merged("42", "ccccccc"))).toBeVisible();
        expect(calls).toEqual([
          "retry",
          "retry",
          "preview-pr",
          "open-pr",
          "pr-checks",
          "preview-merge-pr",
          "preview-merge-pr",
          "merge-pr",
        ]);
      });
