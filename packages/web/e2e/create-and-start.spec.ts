// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import type { StartIntent } from "@stintwork/core";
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
      for (const noSkill of [false, true]) {
        test(`create ${noSkill ? "without skill" : "and start"} ${language} ${width} ${scheme}`, async ({
          page,
        }, info) => {
          const t = language === "en" ? en : zhCN;
          const { snapshot } = largeRequestFixture();
          const item = snapshot.workItems[0];
          item.slug = "new-item";
          item.title = "New item";
          item.workflow = "feature";
          item.stage = "clarify";
          item.column = "clarify";
          item.stages = {};
          item.activeStint = null;
          item.stints = [];
          item.nextStart = undefined;
          item.hasCloseStageProgress = false;
          item.nextStageStart = undefined;
          snapshot.workItems = [];
          snapshot.attentionItems = [];
          snapshot.agents = [codexProfile];
          if (noSkill)
            snapshot.workflows.feature = {
              ...snapshot.workflows.feature,
              stages: snapshot.workflows.feature.stages.map((stage, index) =>
                index === 0 ? { ...stage, skill: null } : stage,
              ),
            };
          const intent: StartIntent = {
            workItem: item.slug,
            cause: { stage: "clarify", commit: "abc", create: true },
            targetStage: "clarify",
            agent: "codex",
            settings: { permissionLevel: "ask" },
            startId: "fixture",
            attempts: [{ id: "attempt" }],
            state: "starting",
          };
          const preparation = {
            agent: "codex",
            source: "installed",
            reason: "compatible",
            phase: "selected",
            adapterVersion: "2.1.1",
          };
          let socket: WebSocketRoute | undefined;
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.addInitScript(
            (theme) => localStorage.setItem("stintwork.theme", theme),
            scheme,
          );
          await stubLanguagePreference(page, language);
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.route("**/api/agents/models", (route) =>
            route.fulfill({
              json: {
                agents: {
                  codex: {
                    options: [
                      {
                        id: "model",
                        name: "Model",
                        currentValue: "fixture-model",
                        options: [{ value: "fixture-model", name: "Fixture model" }],
                      },
                    ],
                    effortsByModel: {},
                    probedAt: "2026-01-01",
                  },
                },
              },
            }),
          );
          await page.routeWebSocket("**/api/live", (connection) => {
            socket = connection;
            connection.send(JSON.stringify(snapshot));
          });
          await page.route("**/api/work-items/preview", (route) =>
            route.fulfill({ json: { slug: "new-item" } }),
          );
          await page.route("**/api/work-items/new-item/next-start/retry", (route) => {
            const body = route.request().postDataJSON();
            if (item.nextStart?.lastFailure?.code === "agent-not-prepared") {
              if (!body.confirm) {
                expect(body).toEqual({});
                return route.fulfill({
                  status: 409,
                  json: { code: "agent-not-prepared", preparation },
                });
              }
              expect(body).toEqual({ confirm: true, preparation });
            }
            item.nextStart = { ...intent, attempts: [...intent.attempts, { id: "retry" }] };
            socket?.send(JSON.stringify(snapshot));
            return route.fulfill({ status: 202, json: { state: "starting" } });
          });
          await page.route("**/api/work-items", (route) => {
            const body = route.request().postDataJSON();
            expect(body.start.agent).toBe("codex");
            if (!noSkill) expect(body.start.model).toBe("fixture-model");
            expect(body.start.startId).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
            item.nextStart = noSkill ? undefined : intent;
            snapshot.workItems = [item];
            socket?.send(JSON.stringify(snapshot));
            return route.fulfill({
              status: 201,
              json: {
                slug: item.slug,
                commit: "abc",
                nextStart: item.nextStart,
                ...(noSkill ? { firstStageSkill: null } : {}),
              },
            });
          });
          await page.goto("/?view=pipeline");
          await expect.poll(() => !!socket).toBe(true);
          await expect(
            page.getByRole("button", { name: t.board.createWorkItem, exact: true }),
          ).toBeVisible();
          await page.keyboard.press("c");
          const dialog = page.getByRole("dialog", { name: t.planning.create.title });
          await expect(
            dialog.getByRole("textbox", { name: t.planning.create.titleLabel }),
          ).toBeFocused();
          await page.keyboard.type("New item");
          if (!noSkill)
            await expect(
              dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }),
            ).toBeVisible();
          const stage = noSkill ? "Clarify" : language === "en" ? "Clarify" : "澄清";
          const submit = dialog.getByRole("button", {
            name: noSkill
              ? t.planning.create.submit
              : t.planning.create.start(stage, "Fixture model"),
            exact: true,
          });
          await expect(submit).toBeEnabled();
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath("create.png") });
          for (
            let i = 0;
            i < 20 && !(await submit.evaluate((element) => element === document.activeElement));
            i++
          )
            await page.keyboard.press("Tab");
          await expect(submit).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(dialog).toHaveCount(0);
          await expect(page.getByRole("heading", { name: "New item", level: 2 })).toBeVisible();
          if (noSkill) {
            await expect(page.getByText(t.conversation.closeStage.ready("Clarify"))).toBeVisible();
          } else {
            await expect(
              page.getByText(t.conversation.nextStart.starting(stage, "Codex")),
            ).toBeVisible();
            await expect(
              page.getByRole("button", { name: t.conversation.startStage(stage), exact: true }),
            ).toHaveCount(0);
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("starting.png") });
            item.nextStart = { ...intent, state: "failed", lastFailure: { code: "start-failed" } };
            socket?.send(JSON.stringify(snapshot));
            await expect(
              page.getByText(t.conversation.nextStart.startFailed, { exact: true }),
            ).toBeVisible();
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("failed.png") });
            await page
              .getByRole("button", { name: t.conversation.nextStart.retry, exact: true })
              .click();
            await expect(
              page.getByText(t.conversation.nextStart.starting(stage, "Codex")),
            ).toBeVisible();
            item.nextStart = {
              ...intent,
              state: "failed",
              lastFailure: { code: "agent-not-prepared" },
            };
            socket?.send(JSON.stringify(snapshot));
            await expect(page.getByText(t.conversation.nextStart.notPrepared)).toBeVisible();
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("not-prepared.png") });
            const prepare = page.getByRole("button", {
              name: t.stints.preparation.confirm,
              exact: true,
            });
            for (
              let i = 0;
              i < 60 && !(await prepare.evaluate((element) => element === document.activeElement));
              i++
            )
              await page.keyboard.press("Tab");
            await expect(prepare).toBeFocused();
            await page.keyboard.press("Enter");
            await expect(page.getByText(t.stints.preparation.installedNotice)).toBeVisible();
            await expect(
              page.getByText(`${t.stints.preparation.source}: ${t.stints.preparation.installed}`),
            ).toBeVisible();
            await expect(page.getByText(/2\.1\.1/)).toBeVisible();
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("preparation-confirm.png") });
            await expect(prepare).toBeFocused();
            await page.keyboard.press("Enter");
            await expect(
              page.getByText(t.conversation.nextStart.starting(stage, "Codex")),
            ).toBeVisible();
          }
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath(noSkill ? "gate.png" : "retry.png") });
        });
      }
    }
  }
}
