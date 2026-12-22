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
        const members = [1, 2, 3, 4, 5, 6];
        const numbers = "01, 02, 03, 04, 05, 06";
        item.tickets = [...members, 7].map((number) => ({
          number,
          slug: `ticket-${number}`,
          title: `Ticket ${number}`,
          status: "ready-for-agent",
          resolved: false,
          blockedBy: number === 7 ? [1] : [],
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
        const eligible = page.getByText(`${t.conversation.sequence.eligible} · ${numbers}`, {
          exact: true,
        });
        await expect(eligible).toBeVisible();
        await expect(group).toBeVisible();
        for (let i = 0; i < 80; i++) {
          await page.keyboard.press("Tab");
          if (
            await group
              .getByRole("radio", { name: t.conversation.nextStart.scopeAll(7) })
              .evaluate((element) => element === document.activeElement)
          )
            break;
        }
        await expect(
          group.getByRole("radio", { name: t.conversation.nextStart.scopeAll(7) }),
        ).toBeFocused();
        await page.keyboard.press("ArrowRight");
        // Radix moves roving focus in a timeout; wait before activating.
        await expect(
          group.getByRole("radio", { name: t.conversation.nextStart.scopeRound(numbers) }),
        ).toBeFocused();
        await page.keyboard.press("Space");
        await expect(
          group.getByRole("radio", { name: t.conversation.nextStart.scopeRound(numbers) }),
        ).toBeChecked();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("six-eligible.png") });
        await page.keyboard.press("Tab");
        await expect(
          page.getByText(t.conversation.nextStart.executionOrder, { exact: true }),
        ).toBeFocused();
        await page.keyboard.press("Enter");
        const keyboardButton = page.getByRole("button", {
          name: t.conversation.nextStart.approveRound(numbers, "Codex"),
        });
        for (let i = 0; i < 80; i++) {
          await page.keyboard.press("Tab");
          if (await keyboardButton.evaluate((element) => element === document.activeElement)) break;
        }
        await expect(keyboardButton).toBeFocused();
        await page.keyboard.press("Enter");
        await expect
          .poll(() => (posted as { scope?: unknown })?.scope)
          .toEqual({ kind: "round", tickets: members });
        const scopes = [
          {
            radio: t.conversation.nextStart.scopeAll(7),
            label: t.conversation.nextStart.approveAll(7, "Codex"),
            body: { kind: "all" },
            expected: item.tickets.map((entry) => `0${entry.number} ${entry.title}`),
          },
          {
            radio: t.conversation.nextStart.scopeRound(numbers),
            label: t.conversation.nextStart.approveRound(numbers, "Codex"),
            body: { kind: "round", tickets: members },
            expected: members.map((n) => `0${n} Ticket ${n}`),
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
        const chooseSix = async () => {
          const picker = page.getByRole("combobox", { name: t.conversation.sequence.chooseTicket });
          await picker.focus();
          await page.keyboard.press("Enter");
          await expect(page.getByRole("option")).toHaveCount(6);
          await page.keyboard.press("End");
          await expect(page.getByRole("option", { name: "06 · Ticket 6" })).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(picker).toBeFocused();
          await expect(picker).toHaveText("06 · Ticket 6");
        };
        await chooseSix();
        await page
          .getByRole("button", { name: t.conversation.nextStart.approveTicket(6, "Codex") })
          .click();
        await expect
          .poll(() => (posted as { scope?: unknown })?.scope)
          .toEqual({ kind: "ticket", ticket: 6 });
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("approval-scope.png") });
        item.stage = "implement";
        item.column = "implement";
        item.activeStint = null;
        const ended = {
          ...stint,
          stage: "implement",
          ticket: 8,
          status: "finished" as const,
          waiting: false,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "abcdef0",
        };
        item.stints = [summarizeStint(ended)];
        item.nextStageStart = undefined;
        item.nextStart = {
          workItem: item.slug,
          cause: { stage: "tickets", commit: "abcdef0" },
          targetStage: "implement",
          scope: { kind: "round", tickets: [8], round: 1 },
          agent: "codex",
          settings: { permissionLevel: "ask" },
          state: "started",
          attempts: [],
          startId: "round-one",
        };
        item.tickets.push({
          ...item.tickets[0],
          number: 8,
          status: "resolved",
          resolved: true,
          path: "issues/08.md",
        });
        item.sequence = { state: "paused", reason: "round-done", round: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(page.getByText(t.conversation.sequence.roundDone(1))).toBeVisible();
        await expect(eligible).toBeVisible();
        await expect(
          page.getByText(`${t.conversation.sequence.remaining} · ${numbers}, 07`),
        ).toBeVisible();
        for (const [index, entry] of scopes.entries()) {
          await page.getByRole("radio", { name: entry.radio }).click();
          const label =
            index === 0
              ? t.conversation.sequence.continueAll(7)
              : index === 1
                ? t.conversation.sequence.continueRound(numbers)
                : t.conversation.sequence.continueTicket("01");
          await page.getByRole("button", { name: label }).click();
          await expect.poll(() => (posted as { scope?: unknown })?.scope).toEqual(entry.body);
        }
        await chooseSix();
        await page
          .getByRole("button", { name: t.conversation.sequence.continueTicket("06") })
          .click();
        await expect
          .poll(() => (posted as { scope?: unknown })?.scope)
          .toEqual({ kind: "ticket", ticket: 6 });
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("round-done.png") });
        item.tickets[0].resolved = true;
        item.tickets[0].status = "resolved";
        item.nextStart.scope = { kind: "ticket", ticket: 1 };
        item.sequence = { state: "paused", reason: "awaiting-merge", ticket: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(page.getByText(t.conversation.sequence.awaitingMerge("01"))).toBeVisible();
        await expect(eligible).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("awaiting-merge.png") });
        const conflict = `src/${"long-path-".repeat(8)}file.ts`;
        item.sequence = {
          state: "paused",
          reason: "merge-blocked",
          ticket: 1,
          branch: "stintwork-tickets/first/01-12345678-1234-1234-1234-123456789abc",
          target: "stintwork/first",
          paths: [conflict],
          error: "conflict",
        };
        socket?.send(JSON.stringify(snapshot));
        await expect(page.getByText(t.conversation.sequence.mergeConflict("01"))).toBeVisible();
        await expect(page.getByText(conflict, { exact: false })).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("merge-conflict.png") });
        item.sequence = { state: "paused", reason: "ticket-done", ticket: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(page.getByText(t.conversation.sequence.ticketDone("01"))).toBeVisible();
        await expect(
          page.getByText(`${t.conversation.sequence.eligible} · 02, 03, 04, 05, 06, 07`),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("ticket-done.png") });
      });
    }
  }
}
