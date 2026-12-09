// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { type StintEvent, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

// Anonymized sequence from the Clarify walkthrough: commands, three question rounds,
// plan permission, edits and the final handoff. No original command or path is retained.
const events: StintEvent[] = [
  { type: "conversation_state", state: "working", at: "2026-01-01T10:00:00Z" },
  { type: "thought", id: "thinking", text: "Review the project" },
  ...Array.from(
    { length: 20 },
    (_, i): StintEvent => ({
      type: "tool_call",
      toolCallId: `command-${i}`,
      kind: "execute",
      status: i === 0 ? "in_progress" : "completed",
      command: `/bin/zsh -lc 'printf item-${i}'`,
    }),
  ),
  { type: "tool_call", toolCallId: "read", kind: "read", locations: [{ path: "docs/guide.md" }] },
  ...[1, 2, 3].flatMap((i): StintEvent[] => [
    {
      type: "question_request",
      requestId: `q${i}`,
      message: `Question ${i}`,
      questions: [],
      schema: {},
    },
    { type: "question_answer", requestId: `q${i}`, outcome: "accept", answers: { choice: "Yes" } },
    {
      type: "tool_call",
      toolCallId: `follow-${i}`,
      kind: "execute",
      command: `printf follow-${i}`,
    },
  ]),
  { type: "tool_call", toolCallId: "verify", kind: "execute", command: "git diff --check" },
  { type: "plan", id: "plan-tasks", entries: [] },
  { type: "message", id: "plan", text: "Proposed plan" },
  {
    type: "permission_request",
    requestId: "approval",
    toolCallId: "plan-tool",
    title: "Approve plan?",
    kind: "switch_mode",
    automatic: false,
    options: [{ optionId: "yes", name: "Approve", kind: "allow_once" }],
  },
  {
    type: "permission",
    requestId: "approval",
    toolCallId: "plan-tool",
    title: "Approve plan?",
    kind: "switch_mode",
    automatic: false,
    decision: { outcome: "selected", optionId: "yes", kind: "allow_once" },
  },
  { type: "tool_call", toolCallId: "edit", kind: "edit", title: "Edit document" },
  {
    type: "file_edit",
    toolCallId: "edit",
    path: "docs/design.md",
    oldText: "Before",
    newText: "After",
  },
  { type: "message", id: "final", text: "Work completed" },
  { type: "conversation_state", state: "waiting", at: "2026-01-01T10:05:00Z" },
  { type: "developer_message", id: "reply", text: "Continue" },
  { type: "conversation_state", state: "working", at: "2026-01-01T10:40:00Z" },
  { type: "tool_call", toolCallId: "next", kind: "execute", command: "printf done" },
  { type: "message", id: "final2", text: "Second turn complete" },
  { type: "conversation_state", state: "waiting", at: "2026-01-01T10:40:05Z" },
];

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    test(`walkthrough work groups ${width}px ${language}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 800 });
      await stubLanguagePreference(page);
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const active = {
        ...recoveryStint("resumed"),
        id: "walkthrough",
        workItem: item.slug,
        waiting: true,
        events,
      };
      item.activeStint = active;
      item.stints = [summarizeStint(active)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const conversation = page.getByRole("region", { name: t.conversation.title });
      const turn = conversation.getByRole("button", {
        name: t.timeline.workedFor(language === "en" ? "5 min" : "5 分"),
      });
      await turn.click();
      const group = conversation.getByRole("button", {
        name: `${t.timeline.execute(20)}${t.timeline.groupSeparator}${language === "en" ? t.timeline.read(1).toLowerCase() : t.timeline.read(1)}`,
      });
      await expect(group).toBeVisible();
      await group.click();
      const list = group.locator("..").locator("div.overflow-y-auto");
      const rhythm = await list.evaluate((element) => {
        const rows = Array.from(element.querySelectorAll(":scope > div > details > summary"));
        const first = rows[0] as HTMLElement;
        const second = rows[1] as HTMLElement;
        const style = getComputedStyle(first);
        return {
          height: first.getBoundingClientRect().height,
          font: parseFloat(style.fontSize),
          line: parseFloat(style.lineHeight),
          pitch: second.getBoundingClientRect().top - first.getBoundingClientRect().top,
          gap: parseFloat(getComputedStyle(element).rowGap),
        };
      });
      expect(rhythm.height).toBeCloseTo(24, 0);
      expect(rhythm.font).toBeCloseTo(14, 0);
      expect(rhythm.line).toBeCloseTo(22.75, 0);
      expect(rhythm.pitch).toBeCloseTo(28, 0);
      expect(rhythm.gap).toBeCloseTo(4, 0);
      expect(
        await conversation
          .locator("[data-timeline-rows]")
          .evaluate((el) => parseFloat(getComputedStyle(el).rowGap)),
      ).toBeCloseTo(6, 0);
      expect(
        await conversation
          .getByText("Work completed")
          .evaluate((el) =>
            parseFloat(
              getComputedStyle(el.closest(".stint-event-message") as HTMLElement).paddingTop,
            ),
          ),
      ).toBeCloseTo(2, 0);
      await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      expect(await list.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(288);
      await expect(conversation.getByText("Question 1", { exact: false }).first()).toBeVisible();
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("walkthrough-groups.png") });
    });
  }
}
