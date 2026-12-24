// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint, type SequenceStatus } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const theme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`sequence pause ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "implement";
        item.column = "implement";
        const waiting = {
          ...active,
          stage: "implement",
          ticket: 1,
          waiting: true,
          events: [],
          recovery: undefined,
        };
        item.activeStint = waiting;
        item.stints = [summarizeStint(waiting)];
        item.sequence = { state: "waiting", ticket: 1 };
        let socket: WebSocketRoute | undefined;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          connection.send(JSON.stringify(snapshot));
        });
        await page.route("**/api/stints/*", (route) => route.fulfill({ json: { stint: waiting } }));
        let resumes = 0;
        await page.route("**/api/work-items/*/sequence/resume", (route) => {
          resumes++;
          return route.fulfill({ status: 202, json: { state: "starting" } });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect.poll(() => !!socket).toBe(true);
        await expect(page.getByText(t.conversation.sequence.waiting("01"))).toBeVisible();
        await expect(page.getByText(t.conversation.sequence.waitingTitle)).toBeVisible();
        expect(
          await page.getByRole("button", { name: t.conversation.sequence.resume }).count(),
        ).toBe(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("waiting.png") });
        const ended = {
          ...waiting,
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "abcdef0",
        };
        item.activeStint = null;
        item.stints = [summarizeStint(ended)];
        const cases: [string, SequenceStatus, string][] = [
          [
            "ended",
            { state: "paused", reason: "stint-ended", ticket: 1 },
            t.conversation.sequence.ended("01"),
          ],
          [
            "failed",
            { state: "paused", reason: "stint-failed", ticket: 1 },
            t.conversation.sequence.failed("01"),
          ],
          // A start that failed is shown by the next-start banner: e2e/sequence-start-failed.spec.ts.
          [
            "blocked",
            {
              state: "paused",
              reason: "no-eligible",
              selection: "blocked",
              ticket: 3,
              tickets: [2],
            },
            t.conversation.sequence.blocked("03", "02"),
          ],
          [
            "cycle",
            { state: "paused", reason: "no-eligible", selection: "cycle", tickets: [2, 4] },
            t.conversation.sequence.cycle(t.conversation.sequence.join("02", "04")),
          ],
          [
            "unknown",
            {
              state: "paused",
              reason: "no-eligible",
              selection: "unknown-blocker",
              ticket: 5,
              tickets: [9],
            },
            t.conversation.sequence.unknown("05", "9"),
          ],
          [
            "unavailable",
            { state: "paused", reason: "tracker-unavailable" },
            t.conversation.sequence.unavailable,
          ],
        ];
        for (const [name, sequence, message] of cases) {
          item.sequence = sequence;
          socket?.send(JSON.stringify(snapshot));
          const shown = ["blocked", "cycle", "unknown", "unavailable"].includes(name)
            ? t.conversation.sequence.withFix(message)
            : message;
          await expect(page.getByText(shown, { exact: true })).toBeVisible();
          await expect(page.getByText(t.conversation.sequence.pausedTitle)).toBeVisible();
          const button = page.getByRole("button", {
            name: t.conversation.sequence.resume,
            exact: true,
          });
          await expect(button).toBeVisible();
          await expect(button).toHaveClass(/bg-primary/);
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath(`${name}.png`) });
        }
        await expect(
          page.getByRole("button", { name: t.conversation.sequence.resume, exact: true }),
        ).toBeDisabled();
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
        item.sequence = {
          state: "paused",
          reason: "no-eligible",
          selection: "ready",
          tickets: [1],
        };
        socket?.send(JSON.stringify(snapshot));
        const button = page.getByRole("button", { name: t.conversation.sequence.continueAll(1) });
        await expect(button).toBeEnabled();
        await button.focus();
        await page.keyboard.press("Enter");
        await expect.poll(() => resumes).toBe(1);
      });
    }
  }
}
