// SPDX-License-Identifier: Apache-2.0
import { writeFile } from "node:fs/promises";
import { expect, type Locator, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { readingtime } from "./readingtime.fixture";
import { checksLine, openChecksLine } from "./support/checks-line";
import { stubLanguagePreference } from "./support/language-preference";
import { stubModelCatalog } from "./support/model-catalog";

// Sample both edges in the same frame. Neither edge includes the app or the scrollport header.
async function measure(heading: Locator) {
  return heading.evaluate(async (node) => {
    const viewport = node.closest("section");
    const content = viewport?.firstElementChild;
    if (!viewport || !content) throw new Error("Missing conversation content");
    await document.fonts.ready;
    let previous = "";
    let stable = 0;
    for (let frame = 0; frame < 120; frame++) {
      await new Promise(requestAnimationFrame);
      const distance = node.getBoundingClientRect().top - content.getBoundingClientRect().top;
      const scroll = viewport.scrollTop;
      const sample = JSON.stringify([distance, scroll, viewport.scrollHeight]);
      stable = sample === previous ? stable + 1 : 0;
      if (stable >= 3) return { distance, scroll, width: window.innerWidth };
      previous = sample;
    }
    throw new Error("Conversation did not settle");
  });
}

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390, 360])
    for (const theme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      test(`nine-stint walkthrough ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        const { snapshot, stints, preview, output, historical, latest } = readingtime();
        const item = snapshot.workItems[0];
        const writes: string[] = [];
        page.on("request", (request) => {
          if (request.method() !== "GET" && /\/api\/(stints|work-items)/.test(request.url()))
            writes.push(request.url());
        });
        await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: theme });
        await stubLanguagePreference(page, language);
        await stubModelCatalog(page);
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/*", (route) => {
          const url = route.request().url();
          return route.fulfill({ json: { stint: stints.find((s) => url.endsWith(`/${s.id}`)) } });
        });
        await page.route("**/api/work-items/*/close-stage", (route) =>
          route.fulfill({ json: preview }),
        );
        await page.route("**/checks/output?*", (route) => {
          const id = new URL(route.request().url()).searchParams.get("execution");
          return id === item.checks?.[0].executionId
            ? route.fulfill({ body: output })
            : route.fulfill({ status: 404 });
        });
        await page.goto("/?view=pipeline&item=readingtime");
        const history = page.getByRole("region", { name: t.conversation.title, exact: true });
        const requests = page.getByRole("region", { name: t.conversation.requests });
        const names = t.workflows.feature.stages;
        const copy = t.conversation.visit;
        const round = t.conversation.reviewRound;
        const checks = t.review.checks;
        const heading = history.getByRole("heading", { name: names.review, exact: true }).first();
        const folded = history.getByRole("button", { name: new RegExp(copy.passed) });
        await expect(folded).toHaveCount(4);
        for (const [i, [stage, outcome]] of [
          [names.clarify, copy.stints(1)],
          [names.spec, copy.spec],
          [names.tickets, copy.created(2)],
          [names.implement, copy.resolved(2, 2)],
        ].entries()) {
          await expect(folded.nth(i)).toContainText(stage);
          await expect(folded.nth(i)).toContainText(outcome);
          await expect(folded.nth(i)).toHaveAttribute("aria-expanded", "false");
        }
        const first = history.getByRole("region", { name: round.title(1), exact: true });
        const second = history.getByRole("region", { name: round.title(2), exact: true });
        const logs = history.getByRole("log", { name: t.stints.messages });
        await expect(first.getByRole("log")).toHaveCount(3);
        await expect(second.getByRole("log")).toHaveCount(1);
        await expect(logs).toHaveCount(4);
        await expect(
          requests.getByText(
            t.conversation.closeStage.approvalBlocked(
              [
                t.coreText["gate.findingsUndecided"]({ count: "1" }),
                t.coreText["gate.checksFailedNames"]({ names: "test" }),
              ].join(", "),
            ),
          ),
        ).toBeInViewport();
        await expect(page.locator("[data-composer-footer]")).toBeInViewport();
        const before = await measure(heading);
        await history.evaluate((el) => el.scrollTo(0, 0));
        const after = await measure(heading);
        expect(before.scroll).toBeGreaterThan(0);
        expect(after.scroll).toBe(0);
        expect(after.distance).toBe(before.distance);
        expect(after.distance).toBeGreaterThan(0);
        expect(after.width).toBe(width);
        if (width === 1440) expect(after.distance).toBeLessThanOrEqual(2500);
        await writeFile(
          info.outputPath("review-distance.json"),
          JSON.stringify({ language, theme, before, after }),
        );
        for (const row of await folded.all()) {
          expect(
            await row.evaluate(
              (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= 28,
            ),
          ).toBe(true);
          expect(
            await row.locator("strong").evaluate((el) => el.scrollWidth <= el.clientWidth),
          ).toBe(true);
        }
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("folded.png") });

        await expect(
          history.getByText("Empty articles still show one minute", { exact: true }),
        ).toHaveCount(1);
        await expect(
          first.getByText("Fix #1 by skipping the minimum for empty articles."),
        ).toBeVisible();
        const automatic = first.getByRole("button", {
          name: new RegExp(t.conversation.nextStart.automaticFix),
        });
        await expect(automatic).toContainText(t.conversation.nextStart.findingCount(1));
        await automatic.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: info.outputPath("finding-fix.png") });
        await expect(first.getByText(round.failed)).toBeVisible();
        await expect(first.getByText(round.unknown)).toBeVisible();
        await expect(
          second.getByText("Punctuation counts as a word", { exact: true }),
        ).toBeVisible();
        await expect(second.getByText(round.failed)).toHaveCount(0);
        const original = await openChecksLine(first, checks.line);
        const rerun = await openChecksLine(history, checks.latest);
        await expect(original).toContainText(historical);
        await expect(rerun).toContainText(latest);
        await expect(checksLine(second)).toHaveCount(0);
        const inspect = { name: checks.commandOutput("test") };
        await original.getByRole("button", inspect).press("Enter");
        await expect(original.getByRole("log")).toContainText(checks.unavailable);
        await expect(first).not.toContainText(latest);
        await original.getByRole("button", inspect).press("Space");
        await first
          .getByText(round.failed)
          .evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: info.outputPath("re-review.png") });
        await rerun.getByRole("button", inspect).press("Enter");
        await expect(rerun).toContainText("pnpm test estimate");
        const log = rerun.getByRole("log", { name: checks.output("test") });
        await expect(log).toContainText(checks.fullOutput("test"));
        expect(await log.getByRole("region").textContent()).toBe(output);
        await log.scrollIntoViewIfNeeded();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("rerun.png") });

        const implement = folded.nth(3);
        await implement.press("Enter");
        await expect(logs).toHaveCount(6);
        await implement.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: info.outputPath("implement.png") });
        for (const row of (await folded.all()).slice(0, 3)) await row.press("Enter");
        await expect(logs).toHaveCount(9);
        for (const [i, stint] of stints.entries()) {
          const messages = logs.nth(i);
          await expect(
            messages.getByText(`Keep the mixed-script examples for ${stint.id}. 保留原文。`),
          ).toHaveCount(1);
          await expect(
            messages.getByText(
              `Compared 24 mixed articles for ${stint.id}, including the empty article.`,
            ),
          ).toHaveCount(1);
          const brief = messages.getByRole("button", {
            name:
              stint.kind === "fix"
                ? t.conversation.fixBrief
                : t.conversation.stageBrief(names[stint.stage as keyof typeof names]),
            exact: true,
          });
          await brief.press("Enter");
          expect(await messages.locator("pre").textContent()).toBe(stint.brief.prompt);
          await brief.press("Space");
          const work = messages.getByRole("button", {
            name: t.timeline.workedFor(`5 ${t.timeline.minute}`),
          });
          await work.press("Enter");
          await expect(
            messages.getByRole("button", { name: t.timeline.execute(24) }),
          ).toBeVisible();
          await work.press("Space");
          const handoff = history
            .getByRole("button", { name: t.stints.handoff, exact: true })
            .nth(i);
          await handoff.press("Enter");
          if (!stint.handoff) throw new Error("Missing fixture handoff");
          await expect(handoff.locator("..")).toContainText(stint.handoff.stoppedAt.split("\n")[0]);
          await handoff.press("Space");
          await expect(handoff).toBeFocused();
        }
        const reports = history.getByRole("button", { name: t.review.findings.rawReply });
        await expect(reports).toHaveCount(3);
        for (const report of await reports.all()) await report.press("Enter");
        await expect(first.getByText(/no structured verdict 原文/)).toBeVisible();
        await expect(first.locator("pre")).toContainText([
          "Empty articles still show one minute",
          "no structured verdict 原文",
        ]);
        await expect(second.locator("pre")).toContainText("Punctuation counts as a word");
        await expect(requests).toBeInViewport();
        await expect(page.locator("[data-composer-footer]")).toBeInViewport();
        await assertLayout(page);
        expect(writes).toEqual([]);
      });
