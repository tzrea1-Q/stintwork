// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { mergeStintEvent, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { fixtureEvents } from "./timeline.fixture";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`large timeline follows and replays at ${width}px ${language}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 600 });
      await stubLanguagePreference(page);
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const failed = {
        ...recoveryStint("resumed"),
        id: "failed-preparation",
        workItem: item.slug,
        status: "preparation-failed" as const,
        startedAt: "2026-10-01T00:00:00Z",
        endedAt: "2026-10-01T00:00:01Z",
        error: "Start connection closed during preparation.",
        errorMessage: { code: "agent.preparationConnectionClosed" as const },
      };
      const active = {
        ...recoveryStint("resumed"),
        id: "large-live",
        workItem: item.slug,
        events: fixtureEvents(),
        waiting: true,
      };
      item.activeStint = active;
      item.stints = [summarizeStint(failed), summarizeStint(active)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.route("**/api/stints/failed-preparation", (route) =>
        route.fulfill({ json: { stint: failed } }),
      );
      let socket: import("@playwright/test").WebSocketRoute | undefined;
      await page.routeWebSocket("**/api/live", (live) => {
        socket = live;
        live.send(JSON.stringify(snapshot));
      });
      await page.route("**/api/stints/large-live/permissions/fixture-permission", (route) => {
        const decision = {
          type: "permission" as const,
          requestId: "fixture-permission",
          toolCallId: "call-599",
          title: "Fixture permission",
          kind: "execute",
          automatic: false,
          decision: { outcome: "selected" as const, optionId: "yes", kind: "allow_once" },
        };
        active.events = mergeStintEvent(active.events, decision);
        socket?.send(
          JSON.stringify({
            type: "stint",
            stintId: active.id,
            workItem: item.slug,
            sequence: 2,
            entry: { type: "event", at: "2026-10-26T10:05:01Z", event: decision },
          }),
        );
        return route.fulfill({ json: {} });
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const main = page.getByRole("main", { name: item.title });
      const conversation = main.getByRole("region", { name: t.conversation.title });
      const queue = main.getByRole("region", { name: t.conversation.queuedMessages });
      await expect(queue.getByText("Fixture reply")).toBeVisible();
      await expect(
        conversation.locator(".stint-event-developer_message").filter({ hasText: "Fixture reply" }),
      ).toHaveCount(0);
      await conversation.evaluate((element) => {
        element.scrollTop = 0;
        element.dispatchEvent(new Event("scroll"));
      });
      await expect(main.getByRole("button", { name: t.timeline.latest })).toBeVisible();
      const next = { type: "message" as const, id: "live-append", text: "Live append" };
      active.events = mergeStintEvent(active.events, next);
      socket?.send(
        JSON.stringify({
          type: "stint",
          stintId: active.id,
          workItem: item.slug,
          sequence: 1,
          entry: { type: "event", at: "2026-10-26T10:05:00Z", event: next },
        }),
      );
      await expect(conversation.getByText("Live append")).toBeAttached();
      expect(await conversation.evaluate((element) => element.scrollTop)).toBe(0);
      await conversation.getByText(t.stints.statuses["preparation-failed"]).click();
      await expect(
        conversation.getByText(t.coreText["agent.preparationConnectionClosed"]),
      ).toBeVisible();
      const group = conversation
        .getByRole("button", {
          name: `${t.timeline.execute(100)}${t.timeline.groupSeparator}${language === "en" ? t.timeline.edit(100).toLowerCase() : t.timeline.edit(100)}`,
          exact: true,
        })
        .first();
      await group.focus();
      await expect(group).toBeFocused();
      await page.keyboard.press("Enter");
      await conversation.getByRole("button", { name: "Command 1", exact: true }).click();
      await expect(conversation.getByText("Output 1", { exact: true })).toBeVisible();
      await group.click();
      await main.getByRole("button", { name: t.timeline.latest }).click();
      await main
        .getByRole("region", { name: t.conversation.requests })
        .locator("[data-permission-id]")
        .getByRole("button", { name: t.conversation.approvalApprove, exact: true })
        .click();
      const latestAfterAnswer = main.getByRole("button", { name: t.timeline.latest });
      if (await latestAfterAnswer.isVisible()) await latestAfterAnswer.click();
      await expect(queue.getByText("Fixture reply")).toBeVisible();
      const completedTurn = conversation.getByRole("button", { name: t.timeline.worked }).first();
      await expect(completedTurn).toBeVisible();
      await completedTurn.click();
      await expect(conversation.getByText("Latest fixture message")).toBeVisible();
      const resumeFollowing = main.getByRole("button", { name: t.timeline.latest });
      await expect(resumeFollowing).toBeVisible();
      await resumeFollowing.click();
      await expect
        .poll(() =>
          conversation.evaluate(
            (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
          ),
        )
        .toBeLessThanOrEqual(40);
      const followed = { type: "message" as const, id: "followed-append", text: "Followed output" };
      active.events = mergeStintEvent(active.events, followed);
      socket?.send(
        JSON.stringify({
          type: "stint",
          stintId: active.id,
          workItem: item.slug,
          sequence: 3,
          entry: { type: "event", at: "2026-10-26T10:05:02Z", event: followed },
        }),
      );
      await expect(conversation.getByText("Followed output")).toBeVisible();
      await expect
        .poll(() =>
          conversation.evaluate(
            (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
          ),
        )
        .toBeLessThanOrEqual(40);
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("large-timeline.png") });
      await page.reload();
      await expect(
        page
          .getByRole("main", { name: item.title })
          .getByRole("region", { name: t.conversation.queuedMessages })
          .getByText("Fixture reply"),
      ).toBeVisible();
    });
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`finished turn and brief at ${width}px ${language} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await stubLanguagePreference(page);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const handoff =
          "## Where I stopped\nOriginal handoff 原文\n## Unresolved\nNone\n## Suggested next\nReview";
        const rawReply = "No findings";
        const active = {
          ...recoveryStint("resumed"),
          id: "finished-turn",
          stage: "review",
          status: "finished" as const,
          endedAt: "2026-10-26T10:00:12Z",
          checkpointCommit: "abcdeff",
          handoff: {
            stint: "finished-turn",
            agent: "codex",
            stoppedAt: "Original handoff 原文",
            unresolved: "None",
            nextStep: "Review",
          },
          findings: { commit: "abcdeff", findings: [], rawReply },
          workItem: item.slug,
          waiting: true,
          brief: {
            ...recoveryStint("resumed").brief,
            prompt: `/grill-with-docs .scratch/example/\n\nWhat the developer asked for:\nBuild a useful feature.\n\nWork item folder: .scratch/example/\n\n## Brief final line`,
          },
          events: [
            {
              type: "conversation_state" as const,
              state: "working" as const,
              at: "2026-10-26T10:00:00Z",
            },
            { type: "message" as const, id: "middle", text: "## Where I stopped\nSame answer" },
            { type: "message" as const, id: "repeat", text: "Same answer" },
            { type: "tool_call" as const, toolCallId: "one", kind: "execute", title: "Read files" },
            { type: "message" as const, id: "final", text: "Final message" },
            {
              type: "conversation_state" as const,
              state: "waiting" as const,
              at: "2026-10-26T10:00:08Z",
            },
            {
              type: "message" as const,
              id: "handoff",
              collection: "handoff" as const,
              text: handoff,
            },
            {
              type: "message" as const,
              id: "report",
              collection: "findings" as const,
              text: rawReply,
            },
          ],
        };
        item.activeStint = null;
        item.stage = "review";
        item.column = "review";
        item.stints = [summarizeStint(active)];
        await page.route("**/api/stints/finished-turn", (route) =>
          route.fulfill({ json: { stint: active } }),
        );
        await page.route(`**/api/work-items/${item.slug}/close-stage`, (route) =>
          route.fulfill({ json: { proposals: [], blockers: [], unresolved: null } }),
        );
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const conversation = page.getByRole("region", { name: t.conversation.title });
        const turn = conversation.getByRole("button", {
          name: t.timeline.workedFor(language === "en" ? "8 s" : "8 秒"),
        });
        await expect(turn).toHaveCount(1);
        await expect(conversation.getByText("Final message")).toBeVisible();
        await expect(conversation.getByText("Same answer", { exact: true })).toHaveCount(2);
        await expect(conversation.getByRole("heading", { name: "Where I stopped" })).toBeVisible();
        await expect(conversation.locator(".stint-event-message")).toHaveCount(3);
        await turn.focus();
        await page.keyboard.press("Enter");
        await expect(conversation.getByRole("button", { name: "Read files" })).toBeVisible();
        await page.keyboard.press("Enter");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("materials-folded.png") });
        for (const [name, text] of [
          [t.conversation.stageBrief(t.workflows.feature.stages.review), active.brief.prompt],
          [t.stints.handoff, handoff],
          [t.review.findings.rawReply, rawReply],
        ]) {
          const disclosure = conversation.getByRole("button", { name, exact: true });
          await expect(disclosure).toHaveAttribute("aria-expanded", "false");
          await disclosure.focus();
          await page.keyboard.press("Enter");
          await expect(disclosure).toBeFocused();
          expect(await disclosure.locator("..").locator("pre").textContent()).toBe(text);
          await assertLayout(page);
          if (name !== t.stints.handoff) await page.keyboard.press("Space");
        }
        await conversation
          .getByRole("button", { name: t.stints.handoff, exact: true })
          .scrollIntoViewIfNeeded();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("finished-turn-expanded.png") });
      });
    }
  }
}
