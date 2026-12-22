// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`waiting composer at ${width}px ${language}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const stint = {
        ...recoveryStint("resumed"),
        id: "waiting",
        workItem: item.slug,
        waiting: true,
        events: [],
      };
      item.activeStint = stint;
      item.stints = [summarizeStint(stint)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.route("**/api/stints/waiting/replies", (route) =>
        route.fulfill({ status: 202, json: {} }),
      );
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const main = page.getByRole("main", { name: item.title });
      await expect(main.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
      const segment = main
        .getByRole("region", { name: t.conversation.title })
        .locator(":scope > div > ol > li")
        .first();
      await segment.locator(":scope > details > summary").click();
      await expect(segment.getByText(t.conversation.waiting, { exact: true })).toBeVisible();
      await expect(main.getByPlaceholder(t.conversation.replyPlaceholder("Codex"))).toBeVisible();
      await expect(
        main
          .locator(".drawer-footer")
          .getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }),
      ).toHaveCount(0);
      await expect(
        main.locator(".drawer-footer").getByRole("button", { name: t.stints.openReview }),
      ).toHaveCount(0);
      if (width < 640) {
        await main.getByRole("button", { name: t.stints.moreActions }).click();
        await expect(page.getByRole("menuitem", { name: t.stints.openReview })).toBeVisible();
        await page.keyboard.press("Escape");
      } else {
        await expect(
          main.locator(".drawer-header").getByRole("button", { name: t.stints.openReview }),
        ).toBeVisible();
      }
      const input = main.getByRole("textbox", { name: t.conversation.reply });
      const initialHeight = (await input.boundingBox())?.height ?? 0;
      await input.fill("One\nTwo\nThree");
      expect((await input.boundingBox())?.height).toBeGreaterThan(initialHeight);
      await input.fill(Array(12).fill("Long reply line").join("\n"));
      expect((await input.boundingBox())?.height).toBeLessThanOrEqual(176);
      expect(await input.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
        true,
      );
      await input.fill("Answer");
      await expect(main.getByRole("button", { name: t.conversation.send })).toBeEnabled();
      await main.getByRole("button", { name: t.conversation.send }).click();
      await expect(input).toHaveValue("");
      await assertLayout(page);
    });
    test(`queued and delivered replies at ${width}px ${language}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const stint = {
        ...recoveryStint("resumed"),
        id: "queue",
        workItem: item.slug,
        waiting: false,
        events: [
          {
            type: "developer_message" as const,
            id: "one",
            text: "First",
            delivery: "delivered" as const,
          },
          {
            type: "developer_message" as const,
            id: "two",
            text: "Second",
            delivery: "queued" as const,
          },
          {
            type: "developer_message" as const,
            id: "three",
            text: "Third",
            delivery: "queued" as const,
          },
        ],
      };
      item.activeStint = stint;
      item.stints = [summarizeStint(stint)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const main = page.getByRole("main", { name: item.title });
      await expect(main.getByText(t.conversation.delivered, { exact: true })).toBeVisible();
      const queue = main.getByRole("region", { name: t.conversation.queuedMessages });
      await expect(queue.getByRole("listitem")).toHaveText([/Second/, /Third/]);
      await expect(
        main.locator(".stint-event-developer_message").filter({ hasText: /Second|Third/ }),
      ).toHaveCount(0);
      await expect(main.getByRole("button", { name: t.conversation.finish })).toHaveCount(0);
      await main.getByRole("textbox", { name: t.conversation.reply }).fill("Another reply");
      await expect(main.getByRole("button", { name: t.conversation.send })).toBeEnabled();
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("queued-replies.png") });
    });
    test(`developer message history at ${width}px ${language}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const stint = {
        ...recoveryStint("resumed"),
        id: "reply-history",
        workItem: item.slug,
        status: "finished" as const,
        endedAt: "2026-11-30T10:05:00Z",
        events: [
          { type: "message" as const, id: "question", text: "Which option?" },
          { type: "developer_message" as const, id: "reply", text: "First line\nSecond line" },
          { type: "message" as const, id: "answer", text: "I will use that." },
        ],
      };
      item.activeStint = null;
      item.stints = [summarizeStint(stint)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.route("**/api/stints/reply-history", (route) =>
        route.fulfill({ json: { stint } }),
      );
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const main = page.getByRole("main", { name: item.title });
      const log = main.getByRole("log", { name: t.stints.messages });
      const message = log.locator(".stint-event-developer_message");
      await expect(message).toContainText(t.conversation.developer);
      await expect(message.locator("p")).toHaveText("First line\nSecond line");
      await expect(message.locator("p")).toHaveCSS("white-space", "pre-wrap");
      const labels = await log.locator(".stint-event").allTextContents();
      expect(labels.findIndex((label) => label.includes("Which option?"))).toBeLessThan(
        labels.findIndex((label) => label.includes("First line")),
      );
      expect(labels.findIndex((label) => label.includes("First line"))).toBeLessThan(
        labels.findIndex((label) => label.includes("I will use that.")),
      );
      const box = await message.locator("div").boundingBox();
      const container = await message.boundingBox();
      expect(
        box &&
          container &&
          box.width <= container.width * 0.81 &&
          Math.abs(box.x + box.width - container.x - container.width) < 2,
      ).toBe(true);
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("developer-message.png") });
    });
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`resting composer with large timeline ${width}px ${language} ${scheme}`, async ({
        page,
      }, info) => {
        const { largeRequestFixture } = await import("./requests.fixture");
        const t = language === "en" ? en : zhCN;
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        const stint = {
          ...active,
          waiting: true,
          events: active.events.filter((event) => event.type !== "permission_request"),
        };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript(
          ({ language, scheme }) => {
            localStorage.setItem("stintwork.language", language);
            localStorage.setItem("stintwork.theme", scheme);
          },
          { language, scheme },
        );
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const composer = page.getByRole("group", { name: t.conversation.reply });
        await expect(composer.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
        await expect(page.getByText("Latest fixture message", { exact: true })).toHaveCount(1);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("resting-composer.png") });
      });
    }
  }
}

test("reply is queued immediately and restored with the reason when rejected", async ({ page }) => {
  const snapshot = structuredClone(dialogSnapshot);
  const item = snapshot.workItems[0];
  const stint = {
    ...recoveryStint("resumed"),
    id: "optimistic",
    workItem: item.slug,
    waiting: false,
    events: [],
  };
  item.activeStint = stint;
  item.stints = [summarizeStint(stint)];
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/stints/optimistic/replies", async (route) => {
    await blocked;
    await route.fulfill({ status: 409, json: { code: "finishing" } });
  });
  await page.goto(`/?view=pipeline&item=${item.slug}`);
  const main = page.getByRole("main", { name: item.title });
  const input = main.getByRole("textbox", { name: en.conversation.reply });
  const conversation = main.getByRole("region", { name: en.conversation.title });
  await input.fill("Continue with the next change");
  await input.press("Enter");
  await expect(input).toHaveValue("");
  const queue = main.getByRole("region", { name: en.conversation.queuedMessages });
  await expect(queue.getByText("Continue with the next change")).toBeVisible();
  await expect(
    conversation
      .locator(".stint-event-developer_message")
      .filter({ hasText: "Continue with the next change" }),
  ).toHaveCount(0);
  release();
  await expect(input).toHaveValue("Continue with the next change");
  await expect(main.getByRole("alert")).toHaveText(en.conversation.replyFinishing);
  await expect(conversation.getByText("Continue with the next change")).toHaveCount(0);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    for (const phase of ["stint", "checks"] as const) {
      test(`review location and focus during ${phase} ${width}px ${language}`, async ({ page }) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await stubLanguagePreference(page, language);
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        item.worktreePath = "/tmp/review-worktree";
        if (phase === "stint") {
          const stint = {
            ...recoveryStint("resumed"),
            workItem: item.slug,
            waiting: true,
            events: [],
          };
          item.activeStint = stint;
          item.stints = [summarizeStint(stint)];
        } else {
          item.activeStint = null;
          item.reviewRound = { phase: "checking", automatic: true, findings: 1 };
        }
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        const header = main.locator(".drawer-header");
        const direct = header.getByRole("button", { name: t.stints.openReview, exact: true });
        const more = header.getByRole("button", { name: t.stints.moreActions });
        await expect(
          main.locator(".drawer-footer").getByRole("button", { name: t.stints.openReview }),
        ).toHaveCount(0);
        if (width < 640) {
          await expect(direct).toBeHidden();
          await more.click();
          await page.getByRole("menuitem", { name: t.stints.openReview, exact: true }).click();
        } else {
          await expect(direct).toBeVisible();
          await direct.click();
        }
        await expect(page.locator(".review-overlay")).toBeVisible();
        await page.getByRole("button", { name: t.review.diff.close }).click();
        await expect(width < 640 ? more : direct).toBeFocused();
      });
    }
  }
}
