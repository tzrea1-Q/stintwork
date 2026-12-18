// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { largeRequestFixture } from "./requests.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const theme of width === 1440 || width === 390 ? ["light", "dark"] : ["light"]) {
      test(`approval scopes ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "tickets";
        item.column = "tickets";
        const stint = {
          ...active,
          stage: "tickets",
          waiting: true,
          events: [],
          recovery: undefined,
        };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        item.nextStageStart = { stage: "implement", ticket: 1, agent: "codex", willStart: true };
        item.tickets = [1, 2, 3, 4, 5].map((number) => ({
          number,
          slug: `ticket-${number}`,
          title: `Ticket ${number}`,
          status: "ready-for-agent",
          resolved: false,
          blockedBy: number === 4 ? [1] : number === 5 ? [2] : [],
          blocked: false,
          comments: [],
          body: "",
          path: `issues/0${number}.md`,
        }));
        let socket: WebSocketRoute | undefined;
        let posted: unknown;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          connection.send(JSON.stringify(snapshot));
        });
        await page.route("**/api/stints/*", (route) => route.fulfill({ json: { stint } }));
        await page.route("**/api/work-items/*/close-stage**", (route) => {
          if (route.request().method() === "POST") {
            posted = route.request().postDataJSON();
            return route.fulfill({ status: 409, json: { code: "test" } });
          }
          return route.fulfill({
            json: {
              stage: "tickets",
              nextStage: "implement",
              next: item.nextStageStart,
              canClose: true,
              blockers: [],
              proposals: [],
              unresolved: null,
            },
          });
        });
        await page.route("**/api/work-items/*/sequence/resume", (route) => {
          posted = route.request().postDataJSON();
          return route.fulfill({ status: 409, json: {} });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect.poll(() => !!socket).toBe(true);
        const group = page.getByRole("radiogroup", { name: t.conversation.nextStart.scopeLabel });
        await expect(group).toBeVisible();
        for (let i = 0; i < 80; i++) {
          await page.keyboard.press("Tab");
          if (
            await group
              .getByRole("radio", { name: t.conversation.nextStart.scopeAll(5) })
              .evaluate((element) => element === document.activeElement)
          )
            break;
        }
        await expect(
          group.getByRole("radio", { name: t.conversation.nextStart.scopeAll(5) }),
        ).toBeFocused();
        await page.keyboard.press("ArrowRight");
        // Radix moves roving focus in a timeout; wait before activating.
        await expect(
          group.getByRole("radio", { name: t.conversation.nextStart.scopeRound("01, 02, 03") }),
        ).toBeFocused();
        await page.keyboard.press("Space");
        await expect(
          group.getByRole("radio", { name: t.conversation.nextStart.scopeRound("01, 02, 03") }),
        ).toBeChecked();
        await page.keyboard.press("Tab");
        await expect(
          page.getByText(t.conversation.nextStart.executionOrder, { exact: true }),
        ).toBeFocused();
        await page.keyboard.press("Enter");
        const keyboardButton = page.getByRole("button", {
          name: t.conversation.nextStart.approveRound("01, 02, 03", "Codex"),
        });
        for (let i = 0; i < 80; i++) {
          await page.keyboard.press("Tab");
          if (await keyboardButton.evaluate((element) => element === document.activeElement)) break;
        }
        await expect(keyboardButton).toBeFocused();
        await page.keyboard.press("Enter");
        await expect.poll(() => (posted as { scope?: unknown })?.scope).toEqual({ kind: "round" });
        const scopes = [
          {
            radio: t.conversation.nextStart.scopeAll(5),
            label: t.conversation.nextStart.approveAll(5, "Codex"),
            body: { kind: "all" },
            expected: ["01 Ticket 1", "02 Ticket 2", "03 Ticket 3", "04 Ticket 4", "05 Ticket 5"],
          },
          {
            radio: t.conversation.nextStart.scopeRound("01, 02, 03"),
            label: t.conversation.nextStart.approveRound("01, 02, 03", "Codex"),
            body: { kind: "round" },
            expected: ["01 Ticket 1", "02 Ticket 2", "03 Ticket 3"],
          },
          {
            radio: t.conversation.nextStart.scopeTicket("01"),
            label: t.conversation.nextStart.approveTicket(1, "Codex"),
            body: { kind: "ticket", ticket: 1 },
            expected: ["01 Ticket 1"],
          },
        ];
        for (const entry of scopes) {
          await group.getByRole("radio", { name: entry.radio }).click();
          const disclosure = page.getByRole("button", {
            name: t.conversation.nextStart.executionOrder,
          });
          if ((await disclosure.getAttribute("aria-expanded")) !== "true") await disclosure.click();
          await expect(disclosure.locator("xpath=following-sibling::ol/li")).toHaveText(
            entry.expected,
          );
          await page.getByRole("button", { name: entry.label }).click();
          await expect.poll(() => (posted as { scope?: unknown })?.scope).toEqual(entry.body);
        }
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("approval-scope.png") });
        item.stage = "implement";
        item.column = "implement";
        item.activeStint = null;
        const ended = {
          ...stint,
          stage: "implement",
          ticket: 1,
          status: "finished" as const,
          waiting: false,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "abcdef0",
        };
        item.stints = [summarizeStint(ended)];
        item.nextStageStart = undefined;
        item.sequence = { state: "paused", reason: "round-done", round: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(page.getByText(t.conversation.sequence.roundDone(1))).toBeVisible();
        for (const [index, entry] of scopes.entries()) {
          await page.getByRole("radio", { name: entry.radio }).click();
          const label =
            index === 0
              ? t.conversation.sequence.continueAll(5)
              : index === 1
                ? t.conversation.sequence.continueRound("01, 02, 03")
                : t.conversation.sequence.continueTicket("01");
          await page.getByRole("button", { name: label }).click();
          await expect.poll(() => (posted as { scope?: unknown })?.scope).toEqual(entry.body);
        }
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("round-done.png") });
        item.sequence = { state: "paused", reason: "ticket-done", ticket: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(page.getByText(t.conversation.sequence.ticketDone("01"))).toBeVisible();
        await page.screenshot({ path: info.outputPath("ticket-done.png") });
      });
    }
  }
}
