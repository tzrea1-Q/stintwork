// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import {
  mergeStintEvent,
  summarizeStint,
  type StintEvent,
  type StintLogEvent,
} from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

function fixtureEvents(): StintEvent[] {
  let events: StintEvent[] = [];
  const add = (event: StintLogEvent) => {
    events = mergeStintEvent(events, event);
  };
  add({ type: "message", id: "agent-preparation-1", text: "Preparation" });
  add({ type: "conversation_state", state: "working" });
  for (let i = 0; i < 600; i++) {
    add({ type: "thought_delta", id: `thought-${i}`, text: `Thinking ${i}` });
    add({ type: "tool_call", toolCallId: `call-${i}`, kind: "execute", title: `Command ${i}` });
    add({
      type: "tool_call_update",
      toolCallId: `call-${i}`,
      status: "completed",
      output: `Output ${i}`,
    });
    add({ type: "file_edit", toolCallId: `edit-${i}`, path: `file-${i}.ts` });
    add({ type: "other", kind: "usage_update", update: { tokens: i } });
    if (i % 100 === 0) {
      add({ type: "message_delta", id: `message-${i}`, text: `Message ${i}` });
      add({ type: "message_delta", id: `message-${i}`, text: " continued" });
    }
  }
  add({
    type: "permission_request",
    requestId: "fixture-permission",
    toolCallId: "call-599",
    title: "Fixture permission",
    kind: "execute",
    automatic: false,
    options: [{ optionId: "yes", name: "Proceed", kind: "allow_once" }],
  });
  add({ type: "message", id: "closing", text: "Latest fixture message" });
  add({ type: "conversation_state", state: "waiting" });
  add({ type: "developer_message", id: "reply", text: "Fixture reply", delivery: "queued" });
  return events;
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`large timeline follows and replays at ${width}px ${language}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 600 });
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
      await expect(conversation.getByText("Fixture reply")).toBeVisible();
      await expect(conversation.getByText(t.conversation.queued(1))).toBeVisible();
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
      const group = conversation.getByText(t.timeline.execute(100), { exact: false }).first();
      await group.focus();
      await page.keyboard.press("Enter");
      await expect(conversation.getByText("Command 1", { exact: true })).toBeVisible();
      await page.keyboard.press("Enter");
      await main.getByRole("button", { name: t.timeline.latest }).click();
      await conversation
        .getByRole("region", { name: t.stints.permissionTitle("Fixture permission") })
        .getByRole("button", { name: "Proceed", exact: true })
        .click();
      await expect(conversation.getByText("Fixture reply")).toBeVisible();
      await expect(conversation.getByText("Latest fixture message")).toBeVisible();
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
        page.getByRole("main", { name: item.title }).getByText("Fixture reply"),
      ).toBeVisible();
    });
  }
}
