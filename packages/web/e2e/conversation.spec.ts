// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { claudeProfile, codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { stageName } from "../src/i18n/workflow-names";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogBrief, dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

for (const language of ["en", "zh-CN"] as const) {
  const t = language === "en" ? en : zhCN;
  for (const width of [1440, 1024, 768, 390]) {
    for (const entry of ["pipeline", "overview", "jump"] as const) {
      test(`conversation from ${entry}, ${width}px ${language}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const workflow = snapshot.workflows[item.workflow];
        const columns = ["clarify", "spec", "implement", "implement"] as const;
        const stints = columns.map((column, index) => ({
          ...recoveryStint("resumed"),
          id: `history-${index}`,
          workItem: item.slug,
          stage: workflow.stages.find((stage) => stage.column === column)?.id ?? column,
          ticket: index > 1 ? index - 1 : null,
          startedAt: `2026-10-0${index + 1}T10:00:00Z`,
          endedAt: `2026-10-0${index + 1}T10:05:00Z`,
          status: "finished" as const,
          checkpointCommit: index === 3 ? null : "a".repeat(40),
          handoff:
            index === 3
              ? null
              : {
                  stint: `history-${index}`,
                  agent: "codex",
                  stoppedAt: `Closure ${index}`,
                  unresolved: "None",
                  nextStep: "Next",
                },
        }));
        item.stints = stints.map(summarizeStint).reverse();
        item.activeStint = null;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/history-*", (route) => {
          const stint = stints.find((value) => route.request().url().endsWith(value.id));
          return route.fulfill({ json: { stint } });
        });
        await page.goto(entry === "overview" ? "/?view=overview" : "/?view=pipeline");
        if (entry === "pipeline") await page.locator(`[data-work-item="${item.slug}"]`).click();
        else if (entry === "overview")
          await page
            .getByRole("main")
            .getByRole("button", {
              name: new RegExp(item.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
            })
            .first()
            .click();
        else {
          await page.getByRole("button", { name: t.topBar.openPalette }).click();
          await page
            .getByRole("dialog")
            .getByRole("option", { name: new RegExp(item.slug) })
            .click();
        }
        const main = page.getByRole("main", { name: item.title });
        await expect(main).toBeVisible();
        if (width === 390) {
          const header = await main.locator(".drawer-header").boundingBox();
          expect(header?.height).toBeLessThanOrEqual(120);
        }
        const segments = main.getByRole("listitem");
        await expect(segments).toHaveCount(4);
        for (const [index, stint] of stints.entries()) {
          const stage = workflow.stages.find((entry) => entry.id === stint.stage);
          if (!stage) throw new Error("Missing fixture stage");
          await expect(segments.nth(index)).toContainText(stageName(workflow, stage, t));
          await expect(segments.nth(index)).toContainText("Codex");
          await expect(segments.nth(index)).toContainText(t.stints.statuses.finished);
          await expect(
            segments.nth(index).locator(`time[datetime="${stint.startedAt}"]`),
          ).toBeVisible();
          if (stint.ticket !== null)
            await expect(segments.nth(index)).toContainText(t.stints.briefTicket(stint.ticket));
          await expect(segments.nth(index)).toContainText(
            index === 3 ? t.stints.noHandoff : `Closure ${index}`,
          );
          await expect(segments.nth(index)).toContainText(
            index === 3 ? t.stints.noCheckpoint : "aaaaaaa",
          );
        }
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("conversation-history.png") });
        await expect(main.getByRole("button", { name: t.stints.openReview })).toBeVisible();
        await main.getByRole("button", { name: t.conversation.details }).click();
        await expect(main.getByRole("tab", { name: t.detailTabs.overview })).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("conversation.png") });
      });
    }
  }
}

for (const override of [false, true]) {
  test(`start Clarify with ${override ? "override" : "default"} agent and reopen`, async ({
    page,
  }) => {
    const snapshot = structuredClone(dialogSnapshot);
    const item = snapshot.workItems[0];
    item.stage = snapshot.workflows[item.workflow].stages.find(
      (stage) => stage.column === "clarify",
    )?.id;
    item.column = "clarify";
    item.stints = [];
    item.activeStint = null;
    const running = {
      ...recoveryStint("resumed"),
      id: "new-stint",
      workItem: item.slug,
      stage: item.stage ?? "clarify",
      agent: override ? "claude" : "codex",
    };
    let starts = 0;
    await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
    await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
    await page.route("**/api/agents", (route) =>
      route.fulfill({ json: { agents: [codexProfile, claudeProfile] } }),
    );
    await page.route(`**/api/work-items/${item.slug}/brief-preview`, (route) =>
      route.fulfill({ json: { ...dialogBrief, agent: "codex" } }),
    );
    await page.route("**/api/stints", (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        workItem: item.slug,
        agent: running.agent,
        ticket: null,
      });
      starts++;
      item.activeStint = running;
      item.stints = [summarizeStint(running)];
      return route.fulfill({ status: 201, json: { id: running.id } });
    });
    await page.goto(`/?view=pipeline&item=${item.slug}`);
    let main = page.getByRole("main", { name: item.title });
    await main.getByRole("button", { name: en.stints.startStint }).click();
    const preview = page.getByRole("dialog", { name: en.stints.briefPreview });
    await expect(preview.getByRole("heading", { name: en.stints.fullPrompt })).toBeVisible();
    if (override) {
      await preview.getByRole("combobox", { name: en.stints.agent }).click();
      await page.getByRole("option", { name: /Claude Code/ }).click();
    }
    await preview.getByRole("button", { name: en.stints.start, exact: true }).click();
    await expect(preview).toBeHidden();
    await page.reload();
    main = page.getByRole("main", { name: item.title });
    await expect(main.getByRole("listitem")).toHaveCount(1);
    await expect(main).toContainText("Agent content 原文");
    expect(starts).toBe(1);
  });
}

test("review, checks and ship remain reachable", async ({ page }) => {
  const snapshot = structuredClone(dialogSnapshot);
  const item = snapshot.workItems[0];
  item.stage = snapshot.workflows[item.workflow].stages.find(
    (stage) => stage.column === "ship",
  )?.id;
  item.column = "ship";
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
  await page.route(`**/api/work-items/${item.slug}/diff`, (route) =>
    route.fulfill({ status: 409, json: { reason: "Fixture unavailable" } }),
  );
  await page.goto(`/?view=pipeline&item=${item.slug}`);
  const main = page.getByRole("main", { name: item.title });
  await main.getByRole("button", { name: en.stints.openReview }).click();
  await expect(page.getByRole("region", { name: en.review.diff.checks })).toBeVisible();
  await page.getByRole("button", { name: en.review.diff.close }).click();
  await main.getByRole("button", { name: en.conversation.details }).click();
  await expect(main.getByRole("region", { name: en.review.ship.label })).toBeVisible();
});

test("a full running stint receives live output and appears once after reopening", async ({
  page,
}) => {
  const snapshot = structuredClone(dialogSnapshot);
  const item = snapshot.workItems[0];
  const running = {
    ...recoveryStint("resumed"),
    id: "live-conversation",
    workItem: item.slug,
    stage: item.stage ?? "spec",
    events: [{ type: "message" as const, id: "initial", text: "Initial live message" }],
  };
  item.activeStint = running;
  item.stints = [summarizeStint(running)];
  let live: import("@playwright/test").WebSocketRoute | undefined;
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (socket) => {
    live = socket;
    socket.send(JSON.stringify(snapshot));
  });
  await page.goto("/?view=pipeline");
  const card = page.getByRole("button", { name: en.card.open(item.slug, item.title) });
  await card.click();
  const main = page.getByRole("main", { name: item.title });
  await expect(main.getByText("Initial live message")).toHaveCount(1);
  expect(live).toBeDefined();
  live?.send(
    JSON.stringify({
      type: "stint",
      stintId: running.id,
      workItem: item.slug,
      sequence: 1,
      entry: {
        type: "event",
        at: "2026-10-26T10:03:00Z",
        event: { type: "message_delta", id: "live-update", text: "Live update once" },
      },
    }),
  );
  await expect(main.getByText("Live update once")).toHaveCount(1);
  await main.getByRole("button", { name: en.stints.closeWorkItem }).click();
  await card.click();
  await expect(main.getByText("Initial live message")).toHaveCount(1);
  await expect(main.getByText("Live update once")).toHaveCount(1);
  await expect(main.locator("section[aria-label='Conversation'] > div > ol > li")).toHaveCount(1);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`empty conversation names the next action, ${width}px ${language}`, async ({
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
      const stage = snapshot.workflows[item.workflow].stages.find(
        (entry) => entry.column === "clarify",
      );
      if (!stage) throw new Error("Missing Clarify stage");
      item.stage = stage.id;
      item.column = "clarify";
      item.stints = [];
      item.activeStint = null;
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const main = page.getByRole("main", { name: item.title });
      await expect(
        main.getByText(
          t.conversation.startHint(stageName(snapshot.workflows[item.workflow], stage, t), "Codex"),
        ),
      ).toBeVisible();
      await expect(main.getByRole("button", { name: t.stints.startStint })).toHaveCount(1);
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("conversation-empty.png") });
    });
  }
}
