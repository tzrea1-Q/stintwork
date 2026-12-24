// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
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
      test(`review fix ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "review";
        item.column = "review";
        item.activeStint = null;
        item.headCommit = "reviewed";
        snapshot.agents = [{ ...codexProfile, displayName: "Codex" }];
        snapshot.attentionItems = [];
        const finding = {
          id: "review:1",
          axis: "Standards" as const,
          severity: "major" as const,
          path: "src/example.ts",
          line: 1,
          title: "Validate input",
          body: "Check the input.",
        };
        const review = {
          ...active,
          id: "review",
          stage: "review",
          ticket: null,
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "reviewed",
          findings: { commit: "reviewed", findings: [finding] },
          events: [],
          recovery: undefined,
        };
        const fix = {
          ...review,
          id: "fix",
          kind: "fix" as const,
          findingIds: [finding.id],
          cause: { stage: "review", commit: "reviewed", reviewNote: "note" },
          startedAt: "2026-10-26T12:00:00Z",
          findings: undefined,
          brief: { ...review.brief, prompt: "Fix the input validation." },
          handoff: {
            stint: "fix",
            agent: "codex" as const,
            stoppedAt: "Input validated.",
            unresolved: "None",
            nextStep: "Review",
          },
        };
        item.stints = [summarizeStint(review)];
        let socket: WebSocketRoute | undefined;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          connection.send(JSON.stringify(snapshot));
        });
        await page.route("**/api/stints/*", (route) =>
          route.fulfill({ json: { stint: route.request().url().endsWith("/fix") ? fix : review } }),
        );
        await page.route("**/api/work-items/*/close-stage", (route) =>
          route.fulfill({
            json: {
              stage: "review",
              nextStage: "ship",
              blockers: [],
              canClose: false,
              proposals: [],
              unresolved: null,
              requirements: [],
            },
          }),
        );
        await page.route("**/api/work-items/*/diff", (route) =>
          route.fulfill({
            json: {
              branch: "feature",
              mainBranch: "main",
              mainCommit: "main",
              mergeBase: "base",
              headCommit: "reviewed",
              files: [],
            },
          }),
        );
        await page.route("**/api/work-items/*/findings/send-back", (route) => {
          const decisions = [
            {
              kind: "finding",
              id: finding.id,
              status: "sent-back",
              reason: "",
              by: "Developer",
              at: "2026-10-26T12:00:00Z",
            },
          ];
          item.reviewDecisions = decisions as typeof item.reviewDecisions;
          item.stints = [summarizeStint(review), summarizeStint(fix)];
          socket?.send(JSON.stringify(snapshot));
          return route.fulfill({ json: { decisions, stage: "review", stageName: "Review" } });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect.poll(() => !!socket).toBe(true);
        if (width < 640) {
          await page
            .locator(".drawer-header")
            .getByRole("button", { name: t.stints.moreActions })
            .click();
          await page.getByRole("menuitem", { name: t.stints.openReview, exact: true }).click();
        } else {
          await page
            .locator(".drawer-header")
            .getByRole("button", { name: t.stints.openReview, exact: true })
            .click();
        }
        const dialog = page.getByRole("dialog");
        const send = dialog.getByRole("button", { name: t.review.diff.sendBack, exact: true });
        await expect(send).toBeEnabled();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("review.png") });
        await send.focus();
        await page.keyboard.press("Enter");
        await expect(dialog.getByText(t.review.diff.sentBack("Codex"))).toBeVisible();
        await page.screenshot({ path: info.outputPath("sent-back.png") });
        await dialog.getByRole("button", { name: t.review.diff.close }).click();
        const conversation = page.getByRole("region", { name: t.conversation.title });
        await expect(
          conversation.getByText(t.conversation.nextStart.findingsSentBack(1)),
        ).toBeVisible();
        const copy = t.conversation.reviewRound;
        const requested = conversation.getByRole("region", { name: copy.title(2) });
        await expect(requested.getByText(copy.requested)).toBeVisible();
        await expect(conversation.getByText(finding.title, { exact: true })).toHaveCount(1);
        const original = conversation.getByRole("article", { name: finding.title });
        await expect(original).toContainText(t.review.findings.statuses["sent-back"]);
        await expect(original).toContainText(t.review.findings.severities.major);
        await expect(original).toContainText("src/example.ts:1");
        const reference = requested.getByRole("link", { name: copy.reference(1, 1) });
        await reference.focus();
        await page.keyboard.press("Enter");
        await expect(original).toBeFocused();
        await expect(conversation.getByText("Input validated.")).toHaveCount(0);
        await conversation.getByRole("button", { name: t.stints.handoff, exact: true }).click();
        await expect(conversation.getByText("Input validated.")).toBeVisible();
        await expect(conversation.getByText(t.conversation.fixBrief)).toBeVisible();
        await expect(
          conversation.getByRole("region", { name: t.stints.reviewFindings }),
        ).toHaveCount(1);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("conversation.png") });
        item.sendBackReason = "no-implementation-stage";
        item.stints = [summarizeStint(review)];
        item.reviewDecisions = [];
        socket?.send(JSON.stringify(snapshot));
        if (width < 640) {
          await page
            .locator(".drawer-header")
            .getByRole("button", { name: t.stints.moreActions })
            .click();
          await page.getByRole("menuitem", { name: t.stints.openReview, exact: true }).click();
        } else {
          await page
            .locator(".drawer-header")
            .getByRole("button", { name: t.stints.openReview, exact: true })
            .click();
        }
        await expect(page.getByText(t.review.diff.noImplementation)).toBeVisible();
        await page.waitForFunction(() =>
          document.getAnimations().every((animation) => animation.playState !== "running"),
        );
        await expect(page.getByRole("button", { name: t.review.diff.sendBack })).toBeDisabled();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("no-implementation.png") });
      });
    }
  }
}
