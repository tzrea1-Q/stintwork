// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { createMemoryRepoFiles, indexProject, summarizeStint, workflowGate } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  test(`reopening Implement keeps each visit on live updates and replay ${language}`, async ({
    page,
  }, info) => {
    const t = language === "en" ? en : zhCN;
    const names = t.workflows.feature.stages;
    const copy = t.conversation.visit;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(
      (value) => localStorage.setItem("stintwork.language", value),
      language,
    );
    const snapshot = recoverySnapshot();
    const item = snapshot.workItems[0];
    const at = (hour: number) => `2026-10-26T${hour}:00:00Z`;
    const stints = [1, 1, 2, null].map((ticket, index) => ({
      ...recoveryStint("resumed"),
      id: `visit-${index}`,
      ticket,
      stage: ticket ? "implement" : "review",
      startedAt: at(10 + index * 2),
      endedAt: at(11 + index * 2),
      status: "finished" as const,
      events: [{ type: "message" as const, id: "reply", text: `Reply ${index}` }],
    }));
    item.stints = stints.map(summarizeStint).reverse();
    item.activeStint = null;
    item.workflow = "feature";
    item.stage = "implement";
    let yaml: string | undefined;
    const tickets = [1, 2].map((number) => ({ number, resolved: true }));
    function gate(action: "approve" | "reopen", hour: number) {
      yaml = workflowGate(
        yaml,
        { workflow: item.workflow, stage: item.stage, tickets },
        "implement",
        action,
        { by: "Dev", at: at(hour), commit: `commit-${hour}` },
      );
      const { stages, stage, column } = indexProject(
        createMemoryRepoFiles({
          ".scratch/recovery/workflow.yaml": yaml,
          ".scratch/recovery/spec.md": "# Recovery",
        }),
        { name: "Fixture" },
      ).workItems[0];
      Object.assign(item, { stages, stage, column });
    }
    gate("approve", 15);
    let live: WebSocketRoute | undefined;
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET" && /\/api\/(stints|work-items)/.test(request.url()))
        writes.push(request.url());
    });
    await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
    await page.route("**/api/work-items/recovery/close-stage", (route) =>
      route.fulfill({ json: { proposals: [], blockers: [], unresolved: null } }),
    );
    await page.routeWebSocket("**/api/live", (socket) => {
      live = socket;
      socket.send(JSON.stringify(snapshot));
    });
    await page.route("**/api/stints/visit-*", (route) =>
      route.fulfill({
        json: { stint: stints.find((stint) => route.request().url().endsWith(stint.id)) },
      }),
    );
    await page.goto("/?view=pipeline&item=recovery");
    const history = page.getByRole("region", { name: t.conversation.title });
    const first = history.getByRole("button", {
      name: new RegExp(`${names.implement}.*${copy.resolved(2, 2)}`),
    });
    await expect(first).toContainText(copy.passed);
    await expect(history.getByText("Reply 3")).toBeVisible();
    gate("reopen", 18);
    live?.send(JSON.stringify(snapshot));
    await expect(first).toContainText(copy.stale);
    await expect(
      history.getByRole("heading", { name: names.implement, exact: true }),
    ).toBeVisible();
    await expect(history.getByText(copy.missing)).toBeVisible();
    await expect(history).toHaveText(
      new RegExp(`${copy.stale}.*Reply 3.*${names.implement}.*${copy.reopened}`, "s"),
    );
    tickets.push({ number: 3, resolved: true });
    gate("approve", 19);
    live?.send(JSON.stringify(snapshot));
    const latest = history.getByRole("button", {
      name: new RegExp(`${copy.resolved(3, 3)}.*${copy.passed}`),
    });
    await expect(latest).toBeVisible();
    await page.reload();
    await expect(latest).toBeVisible();
    await expect(first).toContainText(copy.stale);
    await first.press("Space");
    await expect(history).toHaveText(/Reply 0.*Reply 1.*Reply 2.*commit-15.*Reply 3/s);
    await first.press("Enter");
    await expect(first).toBeFocused();
    await expect(history.getByText("Reply 0")).toHaveCount(0);
    await assertLayout(page);
    await page.screenshot({ path: info.outputPath("visits.png") });
    expect(writes).toEqual([]);
  });

  for (const width of [1440, 1024, 768, 390]) {
    for (const unresolved of ["Which format?", "None"]) {
      test(`conversation gate ${language} ${width} ${unresolved}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const stint = {
          ...recoveryStint("resumed"),
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "abcdef0123456789",
          handoff: {
            stint: "recovery-stint",
            agent: "codex" as const,
            stoppedAt: "Finished",
            unresolved,
            nextStep: "Approve",
          },
        };
        const snapshot = recoverySnapshot(stint);
        const item = snapshot.workItems[0];
        item.activeStint = null;
        item.stints = [summarizeStint(stint)];
        item.memoryProposals = [];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/recovery-stint", (route) =>
          route.fulfill({ json: { stint } }),
        );
        const requests: unknown[] = [];
        await page.route("**/api/work-items/recovery/close-stage", (route) => {
          if (route.request().method() === "GET")
            return route.fulfill({
              json: {
                proposals: [],
                blockers: [],
                unresolved: unresolved === "None" ? null : unresolved,
              },
            });
          requests.push(route.request().postDataJSON());
          item.stage = "review";
          item.column = "review";
          item.stages.do = {
            approved: {
              by: "Developer",
              at: "2026-10-26T12:00:00Z",
              commit: "abcdef0123456789",
              ...(unresolved === "None" ? {} : { unresolvedConfirmed: true }),
            },
          };
          return route.fulfill({ json: { stage: "review" } });
        });
        await page.goto("/?view=pipeline&item=recovery");
        await page
          .getByRole("region", { name: t.conversation.requests })
          .getByRole("button", {
            name: new RegExp(
              t.conversation.closeStage
                .ready(language === "en" ? "Do" : "执行")
                .replace(/[?？]/g, "."),
            ),
          })
          .click();
        const gate = page.getByRole("region", {
          name: t.conversation.closeStage.title(language === "en" ? "Review" : "审查"),
        });
        const approve = gate.getByRole("button", {
          name:
            unresolved === "None"
              ? t.conversation.closeStage.title(language === "en" ? "Review" : "审查")
              : t.conversation.closeStage.confirmApprove,
        });
        await expect(gate).toBeVisible();
        await expect(approve).toBeEnabled();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("gate.png") });
        await approve.click();
        await expect.poll(() => requests.length).toBe(1);
        expect(requests[0]).toEqual({
          decisions: {},
          previewHashes: {},
          unresolvedConfirmed: unresolved !== "None",
          ...(unresolved === "None" ? {} : { confirmedUnresolved: unresolved }),
        });
        await page.reload();
        const conversation = page.getByRole("region", { name: t.conversation.title });
        const row = conversation.getByRole("button", {
          name: new RegExp(t.conversation.visit.passed),
        });
        await expect(row).toHaveAttribute("aria-expanded", "false");
        await row.press("Enter");
        await expect(row).toBeFocused();
        await conversation
          .getByRole("button", { name: t.stints.handoff, exact: true })
          .press("Enter");
        await expect(conversation.getByText(unresolved, { exact: true })).toBeVisible();
        await expect(
          conversation.getByText(
            t.conversation.closeStage.approved(
              language === "en" ? "Do" : "执行",
              language === "en" ? "Review" : "审查",
            ),
          ),
        ).toBeVisible();
      });
    }
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    for (const scheme of ["light", "dark"] as const) {
      test(`Clarify approval introduces Spec ${language} ${width} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript(
          ({ language, scheme }) => {
            localStorage.setItem("stintwork.language", language);
            localStorage.setItem("stintwork.theme", scheme);
          },
          { language, scheme },
        );
        const stint = {
          ...recoveryStint("resumed"),
          stage: "clarify",
          ticket: null,
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "abcdef0123456789",
          handoff: {
            stint: "recovery-stint",
            agent: "codex",
            stoppedAt: "Done",
            unresolved: "None",
            nextStep: "Write the specification",
          },
        };
        const snapshot = recoverySnapshot(stint);
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "clarify";
        item.column = "clarify";
        item.activeStint = null;
        item.stints = [summarizeStint(stint)];
        item.memoryProposals = [];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/recovery-stint", (route) =>
          route.fulfill({ json: { stint } }),
        );
        await page.route("**/api/work-items/recovery/close-stage", (route) => {
          if (route.request().method() === "GET")
            return route.fulfill({
              json: { canClose: true, proposals: [], blockers: [], unresolved: null },
            });
          item.stage = "spec";
          item.column = "spec";
          item.stages.clarify = {
            approved: { by: "Developer", at: "2026-10-26T12:00:00Z", commit: "abcdef0123456789" },
          };
          return route.fulfill({ json: { stage: "spec" } });
        });
        await page.goto("/?view=pipeline&item=recovery");
        await page
          .getByRole("button", {
            name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
            exact: true,
          })
          .click();
        await expect.poll(() => item.stage).toBe("spec");
        await page.reload();
        const conversation = page.getByRole("region", { name: t.conversation.title });
        const divider = conversation.getByRole("heading", {
          name: language === "en" ? "Spec" : "规格",
          exact: true,
        });
        await expect(divider).toBeVisible();
        await expect(divider).toHaveClass(/text-base/);
        await expect(divider.locator("span")).toHaveClass(/rounded-full/);
        await expect(conversation.getByText(t.conversation.stageOutput.spec)).toBeVisible();
        await expect(
          conversation.getByRole("button", {
            name: new RegExp(t.conversation.visit.passed),
            expanded: false,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: t.conversation.startStage(language === "en" ? "Spec" : "规格"),
          }),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("stage-divider.png") });
      });
    }
  }
}
