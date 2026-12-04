// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { questionsFromSchema, summarizeStint } from "@stintwork/core";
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
          if (await area.getByRole("button", { name: t.conversation.nextRequest }).count())
            await area.getByRole("button", { name: t.conversation.nextRequest }).click();
          if (status === "waiting" || status === "stopped") {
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
            await expect(progress.getByText(t.conversation.closeStage.noCheckpoint)).toBeVisible();
            await expect(
              progress.getByRole("button", { name: t.conversation.closeStage.confirmApprove }),
            ).toBeDisabled();
            const progressBox = await progress.boundingBox();
            const choiceBox = await choice.boundingBox();
            if (!progressBox || !choiceBox) throw new Error("Close-stage content is not laid out");
            expect(progressBox.y).toBeLessThan(choiceBox.y);
            await expect(card.getByText(t.conversation.closeStage.working)).toBeVisible();
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.confirmApprove }),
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
    test(`question and close action remain visible together ${language} ${width}`, async ({
      page,
    }) => {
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
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const request = page.getByRole("region", { name: t.conversation.requests });
      await expect(request.getByRole("radio", { name: "A" })).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
          exact: true,
        }),
      ).toBeVisible();
      await assertLayout(page);
    });
  }
}
