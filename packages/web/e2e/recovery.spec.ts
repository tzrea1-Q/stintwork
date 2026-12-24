// SPDX-License-Identifier: Apache-2.0
import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

async function keyboardActivate(page: Page, button: ReturnType<Page["getByRole"]>) {
  await page.keyboard.press("Tab");
  for (let i = 0; i < 100 && !(await button.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
}

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const theme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      test(`restart recovery in two windows ${language} ${width} ${theme}`, async ({
        page,
        context,
      }, info) => {
        test.setTimeout(90_000);
        const t = language === "en" ? en : zhCN;
        const second = await context.newPage();
        const pages = [page, second];
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "spec";
        item.column = "spec";
        item.stages = {};
        item.activeStint = null;
        item.stints = [];
        snapshot.agents = [{ ...codexProfile, displayName: "Codex" }];
        snapshot.attentionItems = [];
        const intent = {
          workItem: item.slug,
          cause: { stage: "clarify", commit: "abc" },
          targetStage: "spec",
          agent: "codex",
          settings: { permissionLevel: "ask" as const },
          startId: "start",
          attempts: [{ id: "attempt" }],
          state: "starting" as const,
        };
        item.nextStart = intent;
        const sockets = new Map<Page, WebSocketRoute>();
        const connections = new Map<Page, number>();
        const requests = { retry: [0, 0], resume: [0, 0], checks: [0, 0] };
        const publish = () => {
          for (const socket of sockets.values()) socket.send(JSON.stringify(snapshot));
        };
        const result = {
          name: "Tests",
          command: "pnpm test",
          status: "cancelled" as const,
          commit: "a".repeat(40),
          durationMs: 10,
          outputExcerpt: "Checks interrupted by a project server restart.",
        };
        for (const [index, window] of pages.entries()) {
          await window.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await window.addInitScript(
            (value) => localStorage.setItem("stintwork.theme", value),
            theme,
          );
          await stubLanguagePreference(window, language);
          await window.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await window.routeWebSocket("**/api/live", (socket) => {
            sockets.set(window, socket);
            connections.set(window, (connections.get(window) ?? 0) + 1);
            socket.send(JSON.stringify(snapshot));
          });
          await window.route("**/api/stints/*", (route) =>
            route.fulfill({ json: { stint: item.activeStint ?? active } }),
          );
          await window.route("**/api/work-items/*/next-start/retry", (route) => {
            requests.retry[index]++;
            item.nextStart = { ...intent, attempts: [...intent.attempts, { id: "retry" }] };
            publish();
            return route.fulfill({ status: 202, json: { state: "starting" } });
          });
          await window.route("**/api/work-items/*/sequence/resume", (route) => {
            requests.resume[index]++;
            item.sequence = { state: "running", ticket: 1 };
            item.nextStart = { ...intent, targetStage: "implement", ticket: 1 };
            publish();
            return route.fulfill({ status: 202, json: { state: "starting" } });
          });
          await window.route("**/api/work-items/*/checks", (route) => {
            if (route.request().method() === "POST") {
              requests.checks[index]++;
              const execution = {
                id: "12345678-1234-1234-1234-123456789abc",
                workItem: item.slug,
                commit: result.commit,
                startedAt: "2026-10-26T10:00:00Z",
                endedAt: null,
                results: [{ ...result, status: "running" as const }],
              };
              item.checks = execution.results;
              item.checkExecution = execution;
              publish();
              return route.fulfill({ status: 202, json: { execution } });
            }
            return route.fulfill({
              json: {
                headCommit: result.commit,
                commands: [{ name: result.name, command: result.command }],
                checks: item.checks ?? [],
                checkExecution: null,
              },
            });
          });
          await window.route("**/api/work-items/*/close-stage", (route) =>
            route.fulfill({
              json: {
                stage: "review",
                nextStage: "ship",
                blockers: [],
                canClose: true,
                proposals: [],
                unresolved: null,
                requirements: [
                  {
                    id: "checks",
                    ready: false,
                    label: { text: "Every configured check passing", code: "gate.checksPassing" },
                    action: { text: "Run checks", code: "gate.runChecks" },
                  },
                ],
              },
            }),
          );
          await window.route("**/api/work-items/*/diff", (route) =>
            route.fulfill({
              json: {
                branch: "work",
                mainBranch: "main",
                mainCommit: result.commit,
                mergeBase: result.commit,
                headCommit: result.commit,
                files: [],
              },
            }),
          );
          await window.goto(`/?view=pipeline&item=${item.slug}`);
        }
        await expect.poll(() => pages.every((p) => connections.get(p) === 1)).toBe(true);
        async function restart(update: () => void) {
          const previous = pages.map((p) => connections.get(p) ?? 0);
          for (const socket of sockets.values()) socket.close();
          sockets.clear();
          update();
          await expect
            .poll(() => pages.every((p, i) => (connections.get(p) ?? 0) > previous[i]))
            .toBe(true);
        }
        async function capture(name: string) {
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath(`${name}.png`) });
        }
        await restart(() => {
          item.nextStart = { ...intent, state: "uncertain", lastFailure: { code: "uncertain" } };
        });
        for (const window of pages) {
          await expect(
            window.getByText(t.conversation.nextStart.uncertain, { exact: true }),
          ).toBeVisible();
          await expect(
            window.getByRole("button", { name: t.conversation.nextStart.retry, exact: true }),
          ).toBeVisible();
        }
        await capture("uncertain");
        await keyboardActivate(
          page,
          page.getByRole("button", { name: t.conversation.nextStart.retry, exact: true }),
        );
        for (const window of pages)
          await expect(
            window.getByText(
              t.conversation.nextStart.starting(t.workflows.feature.stages.spec, "Codex"),
            ),
          ).toBeVisible();
        expect(requests.retry).toEqual([1, 0]);
        await restart(() => {
          item.nextStart = undefined;
          item.stage = "implement";
          item.column = "implement";
          item.sequence = { state: "paused", reason: "stint-ended", ticket: 1 };
          item.tickets = [
            {
              number: 1,
              slug: "one",
              title: "One",
              status: "ready-for-agent",
              resolved: false,
              blocked: false,
              blockedBy: [],
              comments: [],
              path: "issues/01-one.md",
              body: "",
            },
          ];
        });
        for (const window of pages) {
          await expect(window.getByText(t.conversation.sequence.pausedTitle)).toBeVisible();
          await expect(
            window.getByRole("button", {
              name: t.conversation.sequence.continueAll(1),
              exact: true,
            }),
          ).toBeVisible();
        }
        await capture("paused");
        await keyboardActivate(
          page,
          page.getByRole("button", { name: t.conversation.sequence.continueAll(1), exact: true }),
        );
        for (const window of pages) {
          await expect(window.getByText(t.conversation.sequence.pausedTitle)).toHaveCount(0);
          await expect(
            window.getByText(
              t.conversation.nextStart.starting(t.workflows.feature.stages.implement, "Codex"),
            ),
          ).toBeVisible();
        }
        expect(requests.resume).toEqual([1, 0]);
        await restart(() => {
          item.sequence = undefined;
          item.nextStart = undefined;
          item.stage = "review";
          item.column = "review";
          item.stints = [
            summarizeStint({
              ...active,
              stage: "review",
              ticket: null,
              status: "finished",
              endedAt: "2026-10-26T11:00:00Z",
              checkpointCommit: result.commit,
              events: [],
              handoff: {
                stint: active.id,
                agent: active.agent,
                stoppedAt: "Done",
                unresolved: "None",
                nextStep: "Approve",
              },
              findings: { commit: result.commit, findings: [] },
            }),
          ];
          item.headCommit = result.commit;
          item.checks = [result];
          item.checkExecution = null;
        });
        for (const window of pages) {
          await window
            .getByRole("button", {
              name: t.conversation.closeStage.ready(t.workflows.feature.stages.review),
            })
            .click();
          await expect(window.getByText(t.conversation.closeStage.checksInterrupted)).toBeVisible();
          await expect(
            window.getByRole("button", { name: t.review.findings.runAgain, exact: true }),
          ).toBeEnabled();
        }
        await capture("interrupted-checks");
        await page.getByRole("button", { name: t.review.findings.runAgain, exact: true }).click();
        await expect.poll(() => requests.checks).toEqual([1, 0]);
        for (const window of pages)
          await expect(window.getByText(t.conversation.closeStage.checksInterrupted)).toHaveCount(
            0,
          );
        await restart(() => {
          item.reviewRound = { phase: "checking", automatic: true, findings: 1 };
        });
        for (const window of pages)
          await expect(
            window
              .getByRole("region", { name: t.conversation.requests })
              .getByText(t.conversation.reviewRound.checking),
          ).toBeVisible();
        await capture("checking");
        await restart(() => {
          item.reviewRound = undefined;
          item.checks = [];
          item.checkExecution = null;
          const stint = {
            ...recoveryStint("resumed"),
            workItem: item.slug,
            stage: "review",
          };
          item.activeStint = stint;
          item.stints = [summarizeStint(stint)];
        });
        for (const window of pages)
          await expect(
            window.getByText(t.stints.recovery.states.resumed).filter({ visible: true }),
          ).toHaveCount(1);
        await capture("resumed-stint");
      });
