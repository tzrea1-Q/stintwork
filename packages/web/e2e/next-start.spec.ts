// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint, type StartIntent } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`automatic next start ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        const spec = language === "en" ? "Spec" : "规格";
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "clarify";
        item.column = "clarify";
        item.stages = {};
        item.hasCloseStageProgress = false;
        item.nextStageStart = { stage: "spec", agent: "codex", willStart: true };
        const original = {
          ...active,
          stage: "clarify",
          ticket: null,
          waiting: true,
          events: [],
          recovery: undefined,
        };
        item.activeStint = original;
        item.stints = [summarizeStint(original)];
        snapshot.agents = [{ ...codexProfile, displayName: "Codex" }];
        snapshot.attentionItems = [];
        const intent: StartIntent = {
          workItem: item.slug,
          cause: { stage: "clarify", commit: "abc" },
          targetStage: "spec",
          agent: "codex",
          settings: { permissionLevel: "ask", modelFallback: "retired", model: "default" },
          startId: "start",
          attempts: [{ id: "next" }],
          state: "starting",
        };
        let socket: WebSocketRoute | undefined;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          connection.send(JSON.stringify(snapshot));
        });
        await page.route("**/api/stints/*", (route) =>
          route.fulfill({ json: { stint: original } }),
        );
        let retryCount = 0;
        await page.route("**/api/work-items/*/next-start/retry", (route) => {
          if (++retryCount === 1)
            return route.fulfill({ status: 409, json: { code: "attempt-active-or-unknown" } });
          item.nextStart = {
            ...intent,
            attempts: [...intent.attempts, { id: "next-retry" }],
            state: "starting",
          };
          socket?.send(JSON.stringify(snapshot));
          return route.fulfill({ status: 202, json: { state: "starting" } });
        });
        await page.route("**/api/work-items/*/close-stage", (route) => {
          if (route.request().method() === "POST") {
            item.stage = "spec";
            item.column = "spec";
            item.activeStint = null;
            item.stints = [
              summarizeStint({
                ...original,
                status: "finished",
                endedAt: "2026-10-26T11:00:00Z",
                checkpointCommit: "abc",
                handoff: {
                  stint: original.id,
                  agent: "codex",
                  stoppedAt: "Done",
                  unresolved: "None",
                  nextStep: "Spec",
                },
              }),
            ];
            item.nextStart = { ...intent };
            socket?.send(JSON.stringify(snapshot));
            return route.fulfill({
              json: { stage: "spec", next: { state: "starting", stage: "spec", agent: "codex" } },
            });
          }
          return route.fulfill({
            json: {
              stage: "clarify",
              nextStage: "spec",
              next: { stage: "spec", agent: "codex", willStart: true },
              canClose: true,
              blockers: [],
              proposals: [],
              unresolved: null,
            },
          });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect.poll(() => !!socket).toBe(true);
        const approve = page.getByRole("button", {
          name: t.conversation.nextStart.approve(spec, "Codex"),
          exact: true,
        });
        await expect(approve).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("approve.png") });
        await approve.focus();
        await page.keyboard.press("Enter");
        await expect(
          page.getByText(t.conversation.nextStart.starting(spec, "Codex")),
        ).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("starting.png") });
        const failures = [
          ["login-required", "login"],
          ["agent-not-prepared", "notPrepared"],
          ["agent-unavailable", "unavailable"],
          ["preparation-failed", "preparationFailed"],
          ["start-failed", "startFailed"],
          ["approval-stale", "stale"],
          ["checkpoint-moved", "checkpointMoved"],
          ["uncertain", "uncertain"],
        ] as const;
        for (const [code, key] of failures) {
          item.nextStart = {
            ...intent,
            state:
              code === "uncertain" ? "uncertain" : code === "login-required" ? "blocked" : "failed",
            lastFailure: { code },
          };
          socket?.send(JSON.stringify(snapshot));
          await expect(
            page.getByText(t.conversation.nextStart[key], { exact: true }),
          ).toBeVisible();
          if (code === "approval-stale" || code === "checkpoint-moved")
            await expect(
              page.getByRole("button", { name: t.conversation.nextStart.retry, exact: true }),
            ).toHaveCount(0);
          if (code === "login-required")
            await expect(
              page.getByRole("button", { name: t.conversation.nextStart.copy }),
            ).toBeVisible();
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath(`${code}.png`) });
          if (code === "uncertain") {
            await page
              .getByRole("button", { name: t.conversation.nextStart.retry, exact: true })
              .click();
            await expect(page.getByText(t.conversation.nextStart.retryActive)).toBeVisible();
            await page.screenshot({ path: info.outputPath("retry-refused.png") });
            await page
              .getByRole("button", { name: t.conversation.nextStart.retry, exact: true })
              .click();
            await expect(
              page.getByText(t.conversation.nextStart.starting(spec, "Codex")),
            ).toBeVisible();
            await page.screenshot({ path: info.outputPath("retry-starting.png") });
          }
        }
        const started = {
          ...original,
          id: "next",
          stage: "spec",
          cause: { stage: "clarify", commit: "abc", modelFallback: "retired", model: "default" },
        };
        item.nextStart = { ...intent, state: "started", stintId: "next" };
        item.activeStint = started;
        item.stints.push(summarizeStint(started));
        socket?.send(JSON.stringify(snapshot));
        await expect(
          page.getByText(t.conversation.nextStart.cause(language === "en" ? "Clarify" : "澄清")),
        ).toBeVisible();
        await page.getByText(t.conversation.event.fallback, { exact: true }).click();
        await expect(
          page.getByText(t.conversation.nextStart.fallback("retired", "default")),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("divider.png") });
      });
    }
  }
}

test("login-required banner fits a Chinese mobile drawer", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubLanguagePreference(page, "zh-CN");
  const { snapshot, active } = largeRequestFixture();
  const item = snapshot.workItems[0];
  const finished = {
    ...active,
    stage: "clarify",
    ticket: null,
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
  };
  item.workflow = "feature";
  item.stage = "spec";
  item.column = "spec";
  item.activeStint = null;
  item.stints = [summarizeStint(finished)];
  item.nextStart = {
    workItem: item.slug,
    cause: { stage: "clarify", commit: "abc" },
    targetStage: "spec",
    agent: "codex",
    settings: { permissionLevel: "ask" },
    startId: "start",
    attempts: [{ id: "next" }],
    state: "blocked",
    lastFailure: { code: "login-required" },
  };
  snapshot.agents = [{ ...codexProfile, displayName: "Codex" }];
  snapshot.attentionItems = [];
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
  await page.route("**/api/stints/*", (route) => route.fulfill({ json: { stint: finished } }));
  await page.goto(`/?view=pipeline&item=${item.slug}`);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByText(zhCN.conversation.nextStart.login, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: zhCN.conversation.nextStart.copy })).toBeVisible();
  await assertLayout(page);
  await page.screenshot({ path: info.outputPath("login-required-zh-mobile.png") });
});
