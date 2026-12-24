// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { dialogDiff } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { checksLine, openChecksLine } from "./support/checks-line";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 390])
    test(`accept eleven Review findings in one click ${language} ${width}`, async ({
      page,
    }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await stubLanguagePreference(page, language);
      const { snapshot, active } = largeRequestFixture();
      const item = snapshot.workItems[0];
      const commit = "a".repeat(40);
      const findings = Array.from({ length: 11 }, (_, index) => ({
        id: `review:${index + 1}`,
        axis: "Spec" as const,
        severity: "major" as const,
        path: "src/example.ts",
        line: index + 1,
        title: `Finding ${index + 1}`,
        body: "Needs a decision.",
      }));
      item.workflow = "feature";
      item.stage = "review";
      item.column = "review";
      item.stages = {};
      item.activeStint = null;
      item.headCommit = commit;
      item.reviewDecisions = [];
      item.riskyPaths = [];
      item.memoryProposals = [];
      item.checkExecution = null;
      item.checkCommands = [{ name: "Test", command: "test" }];
      item.checks = [
        {
          name: "Test",
          executionId: "passed",
          command: "test",
          status: "passed",
          commit,
          durationMs: 1,
          outputExcerpt: "",
        },
      ];
      item.latestCheckExecution = {
        id: "passed",
        workItem: item.slug,
        commit,
        startedAt: "2026-10-26T11:00:00Z",
        endedAt: "2026-10-26T11:00:01Z",
        results: item.checks,
      };
      item.stints = [
        summarizeStint({
          ...active,
          id: "review-stint",
          stage: "review",
          ticket: null,
          status: "finished",
          waiting: false,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: commit,
          events: [],
          handoff: {
            stint: "review-stint",
            agent: active.agent,
            stoppedAt: "Done",
            unresolved: "None",
            nextStep: "Ship",
          },
          findings: { commit, findings },
        }),
      ];
      snapshot.attentionItems = [];
      let socket: WebSocketRoute | undefined;
      const posts: unknown[] = [];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (connection) => {
        socket = connection;
        connection.send(JSON.stringify(snapshot));
      });
      await page.route("**/api/stints/review-stint", (route) =>
        route.fulfill({ json: { stint: { ...active, ...item.stints[0], events: [] } } }),
      );
      await page.route("**/api/work-items/*/close-stage", async (route) => {
        if (route.request().method() === "POST") {
          posts.push(route.request().postDataJSON());
          await route.fulfill({ json: { stage: "ship" } });
          item.stage = "ship";
          item.column = "ship";
          socket?.send(JSON.stringify(snapshot));
          return;
        }
        await route.fulfill({
          json: {
            stage: "review",
            nextStage: "ship",
            blockers: [],
            canClose: true,
            proposals: [],
            unresolved: null,
            requirements: [
              {
                id: "findings",
                ready: false,
                label: {
                  text: "11 findings need your decision",
                  code: "gate.findingsUndecided",
                  params: { count: "11" },
                },
                action: { text: "Decide findings", code: "gate.decideFindings" },
              },
            ],
          },
        });
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const requests = page.getByRole("region", { name: t.conversation.requests });
      const approve = requests.getByRole("button", {
        name: t.conversation.closeStage.approveAll(t.workflows.feature.stages.ship),
      });
      await expect(approve).toBeEnabled();
      await expect(approve).toHaveCSS("opacity", "1");
      await expect(
        requests.getByText(t.conversation.closeStage.acceptsRemaining(11, 0)),
      ).toBeVisible();
      await page.screenshot({ path: info.outputPath("review-eleven-before-approval.png") });
      await approve.click();
      await expect.poll(() => posts.length).toBe(1);
      expect(posts[0]).toMatchObject({
        acceptRemaining: { findings: findings.map(({ id }) => id), riskyPaths: [] },
      });
      await expect(approve).toHaveCount(0);
      await expect(requests.getByRole("region", { name: t.review.ship.label })).toBeVisible();
    });

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      for (const scenario of ["findings", "stale", "failed-checks"] as const)
        test(`Review blockers ${scenario} ${language} ${width} ${scheme}`, async ({
          page,
        }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.emulateMedia({ colorScheme: scheme });
          await page.addInitScript(
            (value) => localStorage.setItem("stintwork.theme", value),
            scheme,
          );
          await stubLanguagePreference(page, language);
          const { snapshot, active } = largeRequestFixture();
          const item = snapshot.workItems[0];
          const commit = "a".repeat(40);
          const findings = ["First finding", "Second finding"].map((title, index) => ({
            id: `review:${index + 1}`,
            axis: "Spec" as const,
            severity: "major" as const,
            path: "src/example.ts",
            line: index + 1,
            title,
            body: "Needs a decision.",
          }));
          item.workflow = "feature";
          item.stage = "review";
          item.column = "review";
          item.stages = {};
          item.activeStint = null;
          item.headCommit = scenario === "stale" ? "b".repeat(40) : commit;
          if (scenario === "stale") item.evidenceChangedPaths = { [commit]: ["src/example.ts"] };
          item.reviewDecisions = [];
          item.checkExecution = null;
          const output =
            "External 原文 " +
            "x".repeat(4000) +
            "\n" +
            "details\n".repeat(80) +
            "failed test: example";
          const executionId = "12345678-1234-1234-1234-123456789abc";
          item.checkCommands = [{ name: "Test", command: "test 原文" }];
          item.checks = [
            {
              name: "Test",
              command: "test 原文",
              executionId,
              outputLength: output.length,
              status: "failed",
              commit,
              durationMs: 42,
              outputExcerpt: `${output}\nCommand exited with status 7.`,
            },
          ];
          item.latestCheckExecution = {
            id: executionId,
            workItem: item.slug,
            commit,
            startedAt: "2026-10-26T11:01:00.000Z",
            endedAt: "2026-10-26T11:01:00.042Z",
            results: item.checks,
          };
          item.stints = [
            summarizeStint({
              ...active,
              id: "review-stint",
              stage: "review",
              ticket: null,
              status: "finished",
              waiting: false,
              endedAt: "2026-10-26T11:00:00Z",
              checkpointCommit: commit,
              events: [],
              handoff: {
                stint: "review-stint",
                agent: active.agent,
                stoppedAt: "Done",
                unresolved: "None",
                nextStep: language === "en" ? "Review the findings." : "请审查这些发现。",
              },
              findings: { commit, findings: scenario === "findings" ? findings : [] },
            }),
          ];
          snapshot.attentionItems = [];
          const conditions = [
            {
              id: "review",
              ready: true,
              label: { text: "Latest Review stint finished", code: "gate.reviewFinished" },
              action: { text: "Start Review", code: "gate.recordFindings" },
            },
            ...(scenario === "findings"
              ? [
                  {
                    id: "findings",
                    ready: false,
                    label: {
                      text: "2 findings need your decision",
                      code: "gate.findingsUndecided",
                      params: { count: "2" },
                    },
                    action: { text: "Decide findings", code: "gate.decideFindings" },
                  },
                ]
              : []),
            {
              id: "checks",
              ready: false,
              label: {
                text: "Checks failed: Test",
                code: "gate.checksFailedNames",
                params: { names: "Test" },
              },
              action: { text: "Run checks", code: "gate.runChecks" },
            },
            ...(scenario === "stale"
              ? [
                  {
                    id: "freshness",
                    ready: false,
                    label: { text: en.coreText["gate.evidenceStale"], code: "gate.evidenceStale" },
                    action: {
                      text: en.coreText["gate.refreshEvidence"],
                      code: "gate.refreshEvidence",
                    },
                  },
                ]
              : []),
          ];
          await page.route("**/api/work-items/*/diff", (route) =>
            route.fulfill({ json: { ...dialogDiff, files: [] } }),
          );
          await page.route("**/api/stints/review-stint", (route) =>
            route.fulfill({
              json: {
                stint: {
                  ...active,
                  ...item.stints[0],
                  events: [
                    {
                      type: "message",
                      id: "history",
                      text: "Earlier exchange 原文\n\n".repeat(100),
                    },
                  ],
                },
              },
            }),
          );
          const calls: { path: string; body: Record<string, unknown> }[] = [];
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(snapshot)),
          );
          await page.route("**/api/work-items/*/close-stage", (route) => {
            if (route.request().method() === "POST") {
              calls.push({ path: "close", body: route.request().postDataJSON() });
              return route.fulfill({ json: { stage: "ship" } });
            }
            return route.fulfill({
              json: {
                stage: "review",
                nextStage: "ship",
                blockers: [],
                canClose: true,
                proposals: [],
                unresolved: null,
                requirements: conditions,
              },
            });
          });
          await page.route("**/api/work-items/*/findings/*", (route) => {
            const body = route.request().postDataJSON();
            const sendBack = route.request().url().endsWith("send-back");
            calls.push({ path: sendBack ? "send-back" : "decision", body });
            if (!sendBack) {
              item.reviewDecisions = [
                {
                  kind: "finding",
                  id: body.ids[0],
                  status: "accepted",
                  reason: body.reason,
                  by: "Developer",
                  at: "2026-10-26T12:00:00Z",
                },
              ];
              const condition = conditions.find((entry) => entry.id === "findings");
              if (condition) {
                condition.label.text = en.coreText["gate.findingsUndecided"]({ count: "1" });
                Object.assign(condition.label, { params: { count: "1" } });
              }
            }
            return route.fulfill({
              json: sendBack
                ? { decisions: [{ kind: "finding", id: body.ids[0], status: "sent-back" }] }
                : {
                    decision: {
                      kind: "finding",
                      id: body.ids[0],
                      status: "accepted",
                      reason: body.reason,
                    },
                  },
            });
          });
          await page.route("**/checks/output?*", (route) => {
            expect(new URL(route.request().url()).searchParams.get("execution")).toBe(executionId);
            return route.fulfill({ body: output, contentType: "text/plain" });
          });
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const conversation = page.getByRole("region", { name: t.conversation.title });
          const row = checksLine(conversation);
          await expect(row).toContainText(t.review.checks.lineFailed(1));
          await expect(row).toContainText("Test");
          await expect(row).toContainText(`42 ${t.timeline.millisecond}`);
          const checks = await openChecksLine(conversation, t.review.checks.latest);
          await expect(checks.getByText(`42 ${t.timeline.millisecond}`)).toBeVisible();
          await expect(checks).toContainText("failed test: example");
          await expect(checks).toContainText(t.review.checks.exited("7"));
          await expect(checks).not.toContainText("External");
          const disclosure = checks.getByRole("button", {
            name: t.review.checks.commandOutput("Test"),
          });
          await expect(disclosure).toHaveAttribute("aria-expanded", "false");
          if (scenario === "failed-checks") {
            await page.screenshot({ path: info.outputPath("check-excerpt.png") });
            await disclosure.focus();
            await page.keyboard.press("Enter");
            await expect(checks.getByText("test 原文")).toBeVisible();
            const log = checks.getByRole("log", { name: t.review.checks.output("Test") });
            await expect(log).toContainText(t.review.checks.fullOutput("Test"));
            const code = log.getByRole("region");
            expect(await code.textContent()).toBe(output);
            await code.focus();
            // Let Chrome finish horizontal keyboard scrolling before switching axes.
            await code.evaluate((el) => {
              el.addEventListener(
                "scrollend",
                () => {
                  el.dataset.scrolled = "true";
                },
                { once: true },
              );
            });
            await page.keyboard.press("ArrowRight");
            await expect(code).toHaveAttribute("data-scrolled", "true");
            expect(await code.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
            await page.keyboard.press("PageDown");
            await expect.poll(() => code.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
            await code.evaluate((el) => el.scrollTo(0, 0));
            await log.scrollIntoViewIfNeeded();
            await expect(code).toBeInViewport();
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("check-output.png") });
            await disclosure.focus();
            await page.keyboard.press("Space");
            await expect(disclosure).toBeFocused();
            await expect(log).toBeHidden();
          }
          const requests = page.getByRole("region", { name: t.conversation.requests });
          if (scenario === "findings") {
            const needsYou = page.locator("#needs-you-trigger");
            await expect(needsYou).toHaveAccessibleName(`${t.topBar.needsYou} 1`);
            await needsYou.click();
            await expect(
              page.getByRole("dialog").getByText(t.conversation.waitingApproval),
            ).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(needsYou).toBeFocused();
            await expect.poll(() => conversation.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
            await conversation.hover();
            await page.mouse.wheel(0, -10000);
            await expect.poll(() => conversation.evaluate((el) => el.scrollTop)).toBe(0);
            await expect(
              requests.getByRole("status", { name: t.conversation.requestCount(1, 1) }),
            ).toHaveCount(0);
            await expect(page.locator("[data-composer-footer]")).toBeInViewport();
          }
          const approve = requests.getByRole("button", {
            name:
              scenario === "findings"
                ? t.conversation.closeStage.approveAll(t.workflows.feature.stages.ship)
                : scenario === "failed-checks"
                  ? t.conversation.closeStage.approveFailed
                  : t.conversation.closeStage.title(t.workflows.feature.stages.ship),
          });
          if (scenario === "stale") await expect(approve).toBeDisabled();
          else await expect(approve).toBeEnabled();
          await expect(
            requests.getByText(
              t.conversation.closeStage.approvalBlocked(
                scenario === "failed-checks"
                  ? t.coreText["gate.checksFailedNames"]({ names: "Test" })
                  : scenario === "findings"
                    ? `${t.coreText["gate.findingsUndecided"]({ count: "2" })}, ${t.coreText["gate.checksFailedNames"]({ names: "Test" })}`
                    : `${t.coreText["gate.checksFailedNames"]({ names: "Test" })}, ${t.coreText["gate.evidenceStale"]}`,
              ),
            ),
          ).toBeVisible();
          await requests
            .getByRole("button", {
              name: t.conversation.closeStage.ready(t.workflows.feature.stages.review),
            })
            .click();
          const card = requests.getByRole("region", {
            name:
              scenario === "findings"
                ? t.conversation.closeStage.approveAll(t.workflows.feature.stages.ship)
                : scenario === "failed-checks"
                  ? t.conversation.closeStage.approveFailed
                  : t.conversation.closeStage.title(t.workflows.feature.stages.ship),
          });
          await assertLayout(page);
          if (scenario === "findings" && width === 1440) {
            const box = await card.boundingBox();
            expect(box).not.toBeNull();
            expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(900);
            await expect(
              card
                .getByRole("article", { name: t.conversation.reviewRound.reference(1, 1) })
                .getByText("Needs a decision."),
            ).toBeHidden();
          }
          if (scenario === "failed-checks")
            await expect(
              card.getByRole("button", { name: t.review.findings.runAgain }),
            ).toBeVisible();
          await page.screenshot({ path: info.outputPath(`review-${scenario}.png`) });
          if (scenario === "failed-checks") {
            await expect(card.getByText(t.conversation.closeStage.failedWarning)).toBeVisible();
            const trigger = card.getByRole("button", {
              name: t.conversation.closeStage.approveFailed,
            });
            await trigger.focus();
            await page.keyboard.press("Enter");
            const dialog = page.getByRole("dialog");
            await expect(
              dialog.getByRole("heading", { name: t.conversation.closeStage.approveFailedConfirm }),
            ).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await expect(trigger).toBeFocused();
            await trigger.click();
            await dialog.getByRole("button", { name: t.review.findings.cancel }).click();
            await expect(dialog).toBeHidden();
            await trigger.click();
            await expect(
              dialog.getByRole("button", { name: t.conversation.closeStage.approveFailedConfirm }),
            ).toBeDisabled();
            await dialog
              .getByRole("textbox", { name: t.conversation.closeStage.failedReason })
              .fill("Known failure");
            await expect(
              dialog.getByRole("list", { name: t.conversation.event.failedChecks }),
            ).toHaveText(`Test · ${commit}`);
            await expect(dialog).toHaveCSS("opacity", "1");
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("failed-check-reason.png") });
            await dialog
              .getByRole("button", { name: t.conversation.closeStage.approveFailedConfirm })
              .focus();
            await page.keyboard.press("Enter");
            await expect
              .poll(() => calls.find((entry) => entry.path === "close")?.body.failedChecksReason)
              .toBe("Known failure");
          } else if (scenario === "findings") {
            await expect(
              card.getByText(t.conversation.closeStage.checksFailed, { exact: true }),
            ).toHaveCount(0);
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.approveFailed }),
            ).toHaveCount(0);
            await expect(card).toContainText("First finding");
            await expect(conversation.getByText("First finding", { exact: true })).toHaveCount(1);
            const open = card.getByRole("button", { name: t.stints.openReview });
            await open.focus();
            await page.keyboard.press("Enter");
            await expect(page.getByRole("button", { name: t.review.diff.close })).toBeFocused();
            await page.keyboard.press("Escape");
            await expect(open).toBeFocused();
            const first = card.getByRole("article", {
              name: t.conversation.reviewRound.reference(1, 1),
            });
            await card.getByRole("checkbox", { name: "Second finding" }).uncheck();
            await card.getByRole("button", { name: t.review.findings.acceptSelected }).click();
            const acceptance = page.getByRole("dialog");
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("finding-acceptance.png") });
            await acceptance
              .getByRole("textbox", { name: t.review.findings.reason })
              .fill("Accepted");
            await acceptance.getByRole("button", { name: t.review.findings.save }).click();
            await expect
              .poll(() => calls.find((entry) => entry.path === "decision")?.body.ids)
              .toEqual(["review:1"]);
            await expect(acceptance).toBeHidden();
            await expect(first).toHaveCount(0);
            const remaining = t.coreText["gate.findingsUndecided"]({ count: "1" });
            await expect(card.getByText(remaining, { exact: true })).toBeVisible();
            await page.reload();
            await expect(card).toContainText(remaining);
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.approveFailed }),
            ).toHaveCount(0);
            await card
              .getByRole("button", {
                name: t.conversation.closeStage.ready(t.workflows.feature.stages.review),
              })
              .click();
            await expect(first).toHaveCount(0);
            await expect(
              conversation.getByRole("article", { name: "First finding" }),
            ).toContainText(`${t.review.findings.reasonPrefix}Accepted`);
            const send = card.getByRole("button", {
              name: t.review.findings.sendSelected(1, "Codex"),
            });
            await send.focus();
            await page.keyboard.press("Enter");
            await expect
              .poll(() => calls.find((entry) => entry.path === "send-back")?.body.ids)
              .toEqual(["review:2"]);
          } else {
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.approveFailed }),
            ).toHaveCount(0);
          }
        });

for (const language of ["en", "zh-CN"] as const)
  test(`latest checks follow progress, cancellation, rerun and refresh in ${language}`, async ({
    page,
  }) => {
    const t = language === "en" ? en : zhCN;
    const copy = t.review.checks;
    await stubLanguagePreference(page, language);
    const { snapshot } = largeRequestFixture();
    const item = snapshot.workItems[0];
    const commit = "a".repeat(40);
    const command = { name: "Test 原文", command: "node test.js" };
    item.workflow = "feature";
    item.stage = "review";
    item.column = "review";
    item.headCommit = commit;
    item.activeStint = null;
    item.stints = [];
    item.checks = [];
    item.checkCommands = [];
    snapshot.attentionItems = [];
    let socket: WebSocketRoute | undefined;
    await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
    await page.routeWebSocket("**/api/live", (connection) => {
      socket = connection;
      connection.send(JSON.stringify(snapshot));
    });
    await page.route("**/checks/output?*", (route) => route.fulfill({ status: 404 }));
    await page.route("**/api/work-items/*/close-stage", (route) =>
      route.fulfill({
        json: {
          stage: "review",
          nextStage: "ship",
          blockers: [],
          canClose: false,
          proposals: [],
          unresolved: null,
          requirements: [],
        },
      }),
    );
    await page.goto(`/?view=pipeline&item=${item.slug}`);
    const conversation = page.getByRole("region", { name: t.conversation.title });
    const list = conversation.getByRole("list", { name: copy.latest });
    await expect(checksLine(conversation)).toHaveCount(0);
    await expect.poll(() => !!socket).toBe(true);
    item.checkCommands = [command];
    socket?.send(JSON.stringify(snapshot));
    await expect(checksLine(conversation)).toHaveCount(0);
    const startedAt = "2026-10-26T11:00:00Z";
    for (const status of ["pending", "running", "cancelled", "passed"] as const) {
      const id = (status === "passed" ? "d" : "c").repeat(36);
      const outputExcerpt =
        status === "pending" ? "" : status === "passed" ? "second run" : "first run";
      item.checks = [
        {
          ...command,
          executionId: id,
          status,
          commit,
          outputExcerpt,
          durationMs: 0,
          outputLength: outputExcerpt.length,
        },
      ];
      const endedAt = status === "passed" || status === "cancelled" ? "2026-10-26T11:00:01Z" : null;
      const execution = {
        id,
        workItem: item.slug,
        commit,
        startedAt,
        endedAt,
        results: item.checks,
      };
      item.latestCheckExecution = execution;
      item.checkExecution = endedAt ? null : execution;
      socket?.send(JSON.stringify({ type: "checks", execution }));
      if (status === "pending") await openChecksLine(conversation, copy.latest);
      await expect(list.getByText(copy.statuses[status], { exact: true })).toBeVisible();
      if (status === "running") {
        await list.getByRole("button", { name: copy.commandOutput(command.name) }).click();
        await expect(list.getByRole("log")).toContainText("first run");
      }
    }
    await expect(checksLine(conversation)).toContainText(copy.linePassed(1, 1));
    await expect(list).not.toContainText("first run");
    item.headCommit = "b".repeat(40);
    item.evidenceChangedPaths = { [commit]: ["src/changed.ts"] };
    socket?.send(JSON.stringify(snapshot));
    await expect(list.getByText(copy.stale, { exact: true })).toBeVisible();
    await page.reload();
    await openChecksLine(conversation, copy.latest);
    await expect(list.getByText(copy.stale, { exact: true })).toBeVisible();
    await expect(checksLine(conversation)).toContainText(copy.lineOutdated);
    await list.getByRole("button", { name: copy.commandOutput(command.name) }).click();
    await expect(list.getByRole("log")).toContainText(copy.unavailable);
    await expect(list.getByRole("log")).toContainText("second run");
    await expect(list).not.toContainText("first run");
  });
