// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import {
  createMemoryRepoFiles,
  indexProject,
  questionsFromSchema,
  summarizeStint,
} from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`finished ticket stints share an approval ${language} ${width} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "implement";
        item.column = "implement";
        item.activeStint = null;
        item.stages = {};
        item.tickets = indexProject(
          createMemoryRepoFiles({
            [`.scratch/${item.slug}/spec.md`]: "# Fixture",
            ...Object.fromEntries(
              [1, 2, 3].map((ticket) => [
                `.scratch/${item.slug}/issues/0${ticket}-ticket.md`,
                `# Ticket ${ticket}\nStatus: resolved\nBlocked by: none\n`,
              ]),
            ),
          }),
          { name: "" },
        ).workItems[0].tickets;
        item.stints = [1, 2, 3].map((ticket) =>
          summarizeStint({
            ...active,
            id: `ticket-${ticket}`,
            worktree: {
              branch: `stintwork-tickets/fixture/0${ticket}-result`,
              path: "/worktrees/ticket",
            },
            ticketMerge: { state: "verified", before: "b".repeat(40), commit: "c".repeat(40) },
            stage: "implement",
            ticket,
            status: "finished",
            waiting: false,
            startedAt: `2026-10-0${ticket}T00:00:00Z`,
            endedAt: `2026-10-0${ticket}T01:00:00Z`,
            checkpointCommit: "a".repeat(40),
            events: [],
            handoff: {
              stint: `ticket-${ticket}`,
              agent: active.agent,
              stoppedAt: "Done",
              unresolved: ticket < 3 ? `Question ${ticket}` : "None",
              nextStep: "Approve",
            },
          }),
        );
        const resolverId = "resolver-abcdef12-3456-7890-abcd-ef1234567890";
        item.stints.unshift({
          ...item.stints[1],
          id: resolverId,
          ticketMerge: undefined,
          worktree: active.worktree,
          cause: {
            stage: "implement",
            commit: "b".repeat(40),
            ticketResolution: { stintId: "ticket-2", tip: "a".repeat(40) },
          },
          status: "failed",
          checkpointCommit: null,
          startedAt: "2026-10-04T00:00:00Z",
          endedAt: "2026-10-04T01:00:00Z",
          handoff: {
            stint: resolverId,
            agent: active.agent,
            stoppedAt: "Resolution paused",
            unresolved: "Which version?",
            nextStep: "Review the combined result",
          },
        });
        snapshot.attentionItems = [];
        const longChange = `Final ${"long change ".repeat(80)}`;
        const proposals = [1, 2].map((ticket) => ({
          path: "GLOSSARY.md",
          stintId: `ticket-${ticket}`,
          kind: "modified",
          before: ticket === 1 ? "Original" : "First",
          after: ticket === 1 ? "First" : longChange,
          hash: "a".repeat(64),
          diff: `@@ -1 +1 @@\n-old\n+${"long change ".repeat(80)} ${ticket}`,
        }));
        const groups = [
          {
            path: "GLOSSARY.md",
            before: "Original",
            after: longChange,
            hash: "b".repeat(64),
            proposals,
          },
        ];
        const unresolvedItems = [1, 2].map((ticket) => ({
          stintId: `ticket-${ticket}`,
          unresolved: `Question ${ticket}`,
        }));
        unresolvedItems.push({ stintId: resolverId, unresolved: "Which version?" });
        let posted: unknown;
        await page.route("**/api/stints/*", (route) => {
          const stint = item.stints.find((entry) => route.request().url().endsWith(`/${entry.id}`));
          return route.fulfill({ json: { stint: { ...active, ...stint, events: [] } } });
        });
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/work-items/*/close-stage", (route) => {
          if (route.request().method() === "POST") {
            posted = route.request().postDataJSON();
            return route.fulfill({ json: { stage: "review" } });
          }
          return route.fulfill({
            json: {
              stage: "implement",
              nextStage: "review",
              canClose: true,
              blockers: [],
              proposals,
              groups,
              unresolved: null,
              unresolvedItems,
            },
          });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const area = page.getByRole("region", { name: t.conversation.requests });
        const ready = area.getByRole("button", {
          name: t.conversation.closeStage.implementationReady,
        });
        await expect(ready).toBeVisible();
        await expect(
          page.getByText(t.conversation.nextStart.cause(t.workflows.feature.stages.implement), {
            exact: true,
          }),
        ).toHaveCount(0);
        await ready.focus();
        await page.keyboard.press("Enter");
        const card = area.getByRole("region", {
          name: t.conversation.closeStage.title(t.workflows.feature.stages.review),
        });
        await expect(card.getByText(t.conversation.closeStage.groupCount(2))).toBeVisible();
        const choice = card.getByRole("checkbox", { name: "GLOSSARY.md" });
        await choice.focus();
        await page.keyboard.press("Space");
        await expect(card.getByText(t.conversation.closeStage.groupWarning)).toBeVisible();
        await card.getByRole("button", { name: /GLOSSARY.md/ }).click();
        const stint = card.getByRole("button", {
          name: new RegExp(t.conversation.closeStage.ticketLabel("02")),
        });
        await expect(stint).toContainText(t.conversation.closeStage.stintLabel("ticket-2"));
        await expect(stint).toHaveAttribute("aria-expanded", "false");
        await stint.click();
        await expect(stint).toHaveAttribute("aria-expanded", "true");
        const nestedDiff = stint.locator("..").locator(".review-hunk");
        await expect(nestedDiff).toBeVisible();
        expect(await nestedDiff.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
        await expect(card.getByText("Question 1")).toBeVisible();
        await expect(card.getByText("Question 2")).toBeVisible();
        const resolver = card.getByText(new RegExp(resolverId));
        await expect(resolver).toContainText(t.conversation.sequence.resolving);
        await resolver.scrollIntoViewIfNeeded();
        await expect(resolver).toBeInViewport();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("ticket-stints-approval.png") });
        await card.getByRole("button", { name: t.conversation.closeStage.confirmApprove }).click();
        await expect
          .poll(() => posted)
          .toMatchObject({
            decisions: { "GLOSSARY.md": "reject" },
            previewHashes: { "GLOSSARY.md": "b".repeat(64) },
            confirmedUnresolvedItems: unresolvedItems,
          });
      });
    }
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      for (const status of ["waiting", "stopped", "failed"] as const) {
        test(`close stage ${language} ${width} ${scheme} ${status}`, async ({ page }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.addInitScript(
            ({ language, scheme }) => {
              localStorage.setItem("stintwork.language", language);
              localStorage.setItem("stintwork.theme", scheme);
            },
            { language, scheme },
          );
          await stubLanguagePreference(page);
          const { snapshot, active } = largeRequestFixture();
          const item = snapshot.workItems[0];
          item.workflow = "feature";
          item.stage = "clarify";
          item.column = "clarify";
          const stint = {
            ...active,
            stage: "clarify",
            ticket: null,
            waiting: status === "waiting",
            status: status === "stopped" ? ("stopped" as const) : ("running" as const),
            endedAt: status === "stopped" ? "2026-10-26T11:00:00Z" : null,
            checkpointCommit: status === "stopped" ? "abcdef" : null,
            handoff:
              status === "stopped"
                ? {
                    stint: active.id,
                    agent: active.agent,
                    stoppedAt: "Done",
                    unresolved: "Question?",
                    nextStep: "Review",
                  }
                : null,
            events: active.events.filter(
              (event) => event.type !== "permission_request" && event.type !== "developer_message",
            ),
          };
          item.hasCloseStageProgress = status === "failed";
          item.activeStint = status === "stopped" ? null : stint;
          item.stints = [summarizeStint(stint)];
          const proposals = [
            { path: "GLOSSARY.md", kind: "modified", hash: "a".repeat(64) },
            {
              path: `docs/adr/${"long-name-".repeat(10)}decision.md`,
              kind: "added",
              hash: "b".repeat(64),
            },
          ];
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.route("**/api/stints/large-live", (route) =>
            route.fulfill({ json: { stint } }),
          );
          await page.route("**/api/work-items/*/close-stage", (route) =>
            route.fulfill({
              json: {
                stage: "clarify",
                nextStage: "spec",
                blockers: status === "failed" ? ["agent-working"] : [],
                proposals,
                unresolved: "Unresolved question with long content. ".repeat(8),
                ...(status === "failed"
                  ? {
                      progress: {
                        decisions: {},
                        unresolvedConfirmed: false,
                        steps: [
                          { id: "handoff", status: "done" },
                          { id: "checkpoint", status: "failed", error: "no-checkpoint" },
                          { id: "memory", status: "pending" },
                          { id: "approval", status: "pending" },
                        ],
                      },
                    }
                  : {}),
              },
            }),
          );
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(snapshot)),
          );
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const area = page.getByRole("region", { name: t.conversation.requests });
          if (status === "waiting") {
            await expect(
              area.getByRole("status", { name: t.conversation.requestCount(1, 2) }),
            ).toBeVisible();
            const next = area.getByRole("button", { name: t.conversation.nextRequest });
            await next.focus();
            await page.keyboard.press("Enter");
            const reply = page.locator("[data-composer-reply]");
            await expect(reply).toBeFocused();
            await reply.fill("Change request 原文");
            const previous = area.getByRole("button", { name: t.conversation.previousRequest });
            await previous.focus();
            await page.keyboard.press("Enter");
            await expect(reply).toHaveValue("Change request 原文");
          }
          if (status === "stopped") {
            await expect(
              area.getByRole("button", {
                name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
                exact: true,
              }),
            ).toBeVisible();
            const ready = area.getByRole("button", {
              name: new RegExp(
                t.conversation.closeStage
                  .ready(language === "en" ? "Clarify" : "澄清")
                  .replace(/[?？]/g, "."),
              ),
            });
            await expect(ready).toHaveAttribute("aria-expanded", "false");
            await ready.click();
          }
          const card = area.getByRole("region", {
            name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
          });
          await expect(card).toBeVisible();
          const choice = card.getByRole("checkbox", { name: /GLOSSARY/ });
          await choice.focus();
          await page.keyboard.press("Space");
          await expect(card.getByText(t.conversation.closeStage.warning)).toBeVisible();
          if (status === "failed") {
            const progress = card.locator("[data-close-progress]");
            await expect(progress.getByRole("listitem")).toHaveCount(4);
            await expect(card.getByText(t.conversation.closeStage.noCheckpoint)).toBeVisible();
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.retry }),
            ).toBeDisabled();
            const progressBox = await progress.boundingBox();
            const choiceBox = await choice.boundingBox();
            if (!progressBox || !choiceBox) throw new Error("Close-stage content is not laid out");
            expect(progressBox.y).toBeLessThan(choiceBox.y);
            await expect(card.getByText(t.conversation.closeStage.working)).toBeVisible();
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.retry }),
            ).toBeDisabled();
          }
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath("close-stage.png") });
        });
      }
    }
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`the gate points back to a blocking question ${language} ${width}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await stubLanguagePreference(page);
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const { snapshot, active } = largeRequestFixture();
      const item = snapshot.workItems[0];
      item.workflow = "feature";
      item.stage = "clarify";
      item.column = "clarify";
      const schema = {
        type: "object",
        required: ["choice"],
        properties: { choice: { type: "string", title: "Choose", enum: ["A", "B"] } },
      };
      const stint = {
        ...active,
        stage: "clarify",
        ticket: null,
        waiting: true,
        events: [
          {
            type: "question_request" as const,
            requestId: "q",
            message: "Choose",
            schema,
            questions: questionsFromSchema(schema),
          },
        ],
      };
      item.activeStint = stint;
      item.stints = [summarizeStint(stint)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.route("**/api/work-items/*/close-stage", (route) =>
        route.fulfill({
          json: { blockers: ["question-pending"], proposals: [], unresolved: null },
        }),
      );
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const request = page.getByRole("region", { name: t.conversation.requests });
      await expect(request.getByRole("radio", { name: "A" })).toBeVisible();
      await expect(
        request.getByRole("status", { name: t.conversation.requestCount(1, 3) }),
      ).toBeVisible();
      await request.getByRole("button", { name: t.conversation.nextRequest }).click();
      await expect(request.getByText(t.conversation.closeStage.question)).toBeVisible();
      await expect(
        request.getByRole("button", {
          name: t.conversation.closeStage.title(t.workflows.feature.stages.spec),
        }),
      ).toBeDisabled();
      await request.getByRole("button", { name: t.conversation.closeStage.jump }).click();
      await expect(request.getByRole("radio", { name: "A" })).toBeVisible();
      await assertLayout(page);
    });
  }
}
