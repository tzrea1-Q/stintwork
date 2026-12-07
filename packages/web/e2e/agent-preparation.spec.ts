// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { AgentAvailability } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { dialogBrief, dialogItem, dialogSnapshot, gate } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";
import { stubModelCatalog } from "./support/model-catalog";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
  await stubModelCatalog(page);
});

async function capture(page: Page, testInfo: TestInfo, state: string) {
  const dialog = page.locator('.brief-preview-sheet[data-state="open"]');
  await expect(dialog).toBeVisible();
  await assertLayout(page, { region: ".brief-preview-sheet" });
  await dialog.screenshot({ path: testInfo.outputPath(`${state}.png`), animations: "disabled" });
}

// Browser-local streaming fake: Playwright route.fulfill buffers a whole response.
async function preparationFake(page: Page) {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    let attempt = 0;
    const encoder = new TextEncoder();
    const send = (value: unknown) =>
      controller?.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
    const progress = (phase: string, source = attempt === 1 ? "bundled" : "installed") =>
      send({
        type: "preparation",
        stintId: `fixture-${attempt}`,
        progress: {
          phase,
          ...(phase === "confirm"
            ? {
                source,
                reason: source === "bundled" ? "handshake failed" : "compatible",
                executable: {
                  path: `/fixture/${"long-directory/".repeat(12)}codex`,
                  version: source === "bundled" ? "0.159.3" : "0.163.0",
                },
                adapterVersion: "2.1.1",
                ...(source === "bundled" ? { downloadBytes: 136113744 } : {}),
              }
            : {}),
        },
      });
    window.addEventListener("fixture-preparation", ((event: CustomEvent<string>) => {
      if (event.detail === "failure" || event.detail === "success") {
        send({
          type: "result",
          status: event.detail === "success" ? 201 : 503,
          body: { reason: "Fixture offline preparation failure. Retry with the same pins." },
        });
        controller?.close();
        controller = undefined;
      } else if (event.detail === "agent-ready") {
        send({
          type: "availability",
          agent: "codex",
          availability: { available: true, canStart: true },
        });
      } else progress(event.detail);
    }) as EventListener);
    window.fetch = async (input, options) => {
      const url = String(input);
      if (url === "/api/stints") {
        attempt++;
        const body = new ReadableStream<Uint8Array>({
          start(value) {
            controller = value;
          },
        });
        options?.signal?.addEventListener(
          "abort",
          () => {
            controller?.close();
            controller = undefined;
          },
          { once: true },
        );
        progress("confirm");
        return new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
      }
      if (/\/api\/stints\/fixture-\d+\/confirm-agent$/.test(url)) {
        progress("installing");
        return new Response("{}");
      }
      if (/\/api\/stints\/fixture-\d+\/stop$/.test(url)) {
        send({ type: "result", status: 503, body: { reason: "Cancelled" } });
        controller?.close();
        controller = undefined;
        return new Response("{}", { status: 202 });
      }
      return original(input, options);
    };
  });
}

for (const language of ["en", "zh-CN"] as const) {
  const t = language === "en" ? en : zhCN;
  for (const width of [1440, 1024, 768, 390, 360]) {
    for (const colorScheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test.describe(`agent preparation ${width}px ${language} ${colorScheme}`, () => {
        test.beforeEach(async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
          await page.addInitScript(
            (choice) => localStorage.setItem("stintwork.language", choice),
            language,
          );
          await page.route("**/api/project", (route) => route.fulfill({ json: dialogSnapshot }));
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(dialogSnapshot)),
          );
        });

        // Each state gets its own budget; screenshots and keyboard checks no longer accumulate.
        for (const state of [
          "not-prepared",
          "missing-executable",
          "login-required",
          "incompatible",
          "preparation-failed",
          "ready",
        ] as const) {
          test(`local ${state}, source details, keyboard dismissal and focus return`, async ({
            page,
          }, testInfo) => {
            const loading = gate();
            let availability: AgentAvailability = {
              available: false,
              kind: "not-prepared",
              canStart: true,
            };
            await page.route("**/api/agents", (route) =>
              route.fulfill({ json: { agents: [{ ...codexProfile, availability }] } }),
            );
            await page.route("**/api/work-items/dialog-item/brief-preview", async (route) => {
              await loading.ready;
              await route.fulfill({ json: dialogBrief });
            });
            await page.goto("/?item=dialog-item");
            const parent = page.getByRole("main", {
              name: dialogItem.title,
              exact: true,
            });
            const trigger = parent.getByRole("button", {
              name: /^(Start(?: .+)? stint|开始.* Stint)$/,
              exact: true,
            });
            const dialog = page.getByRole("dialog", { name: t.stints.briefPreview });
            if (state === "not-prepared") {
              await trigger.click();
              await expect(dialog.getByText(t.stints.readingBrief)).toBeVisible();
              await capture(page, testInfo, "loading");
              loading.release();
              await expect(
                dialog.getByRole("button", { name: t.stints.start, exact: true }),
              ).toBeEnabled();
              await page.keyboard.press("Escape");
              await expect(trigger).toBeFocused();
            } else loading.release();

            availability = {
              available: state === "ready",
              canStart: true,
              kind: state === "ready" ? undefined : state,
              selection: {
                source: state === "ready" ? "installed" : "bundled",
                reason: state === "ready" ? "compatible" : "missing",
                executable: {
                  path: `/fixture/${"long-path/".repeat(20)}codex`,
                  version: state === "ready" ? "0.163.0" : "0.159.3",
                },
                adapterVersion: "2.1.1",
                ...(state === "ready" ? {} : { downloadBytes: 136113744 }),
              },
            };
            await trigger.click();
            await expect(
              dialog.getByText(t.stints.preparation.states[state], { exact: true }),
            ).toBeVisible();
            await expect(
              dialog.getByRole("button", { name: t.stints.start, exact: true }),
            ).toBeEnabled();
            if (state === "login-required")
              await expect(dialog.getByText("codex login", { exact: true })).toBeVisible();
            if (state === "ready") {
              await dialog
                .getByText(`Codex 0.163.0 · ${t.stints.preparation.adapter} 2.1.1`)
                .locator("xpath=ancestor::details[1]/summary")
                .click();
              await expect(
                dialog.getByText(`Codex 0.163.0 · ${t.stints.preparation.adapter} 2.1.1`),
              ).toBeVisible();
              await expect(
                dialog.getByText(
                  `${t.stints.preparation.source}: ${t.stints.preparation.installed}`,
                ),
              ).toBeVisible();
              await expect(
                dialog.getByText(`/fixture/${"long-path/".repeat(20)}codex`),
              ).toBeHidden();
            }
            await capture(page, testInfo, state === "ready" ? "installed-ready" : state);
            if (state === "ready") {
              await dialog
                .locator("details details")
                .getByText(t.stints.preparation.details, { exact: true })
                .click();
              await expect(
                dialog.getByText(`/fixture/${"long-path/".repeat(20)}codex`),
              ).toBeVisible();
              await assertLayout(page, { region: ".brief-preview-sheet" });
            }
            const picker = dialog.getByRole("button", {
              name: t.stints.modelPicker.model,
              exact: true,
            });
            await picker.click();
            await expect(page.getByRole("listbox")).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(page.getByRole("listbox")).toBeHidden();
            await expect(picker).toBeFocused();
            await expect(dialog).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(trigger).toBeFocused();
          });
        }

        test("bundled notice before download, progress, cancel, failure, retry and actual installed source", async ({
          page,
        }, testInfo) => {
          await preparationFake(page);
          await page.route("**/api/agents", (route) =>
            route.fulfill({
              json: {
                agents: [
                  {
                    ...codexProfile,
                    availability: {
                      available: false,
                      kind: "not-prepared",
                      canStart: true,
                      selection: {
                        source: "pending",
                        reason: "unverified",
                        adapterVersion: "2.1.1",
                      },
                    },
                  },
                ],
              },
            }),
          );
          await page.route("**/api/work-items/dialog-item/brief-preview", (route) =>
            route.fulfill({ json: dialogBrief }),
          );
          await page.goto("/?item=dialog-item");
          const parent = page.getByRole("main", {
            name: dialogItem.title,
            exact: true,
          });
          const trigger = parent.getByRole("button", {
            name: /^(Start(?: .+)? stint|开始.* Stint)$/,
            exact: true,
          });
          await trigger.click();
          const dialog = page.getByRole("dialog", { name: t.stints.briefPreview });
          await dialog.getByRole("button", { name: t.stints.start, exact: true }).click();
          await expect(
            dialog.getByText(`${t.stints.preparation.source}: ${t.stints.preparation.bundled}`, {
              exact: true,
            }),
          ).toBeVisible();
          await expect(dialog.getByText(t.stints.preparation.bundledNotice(136))).toBeVisible();
          await expect(dialog.getByRole("progressbar")).toHaveCount(0);
          await capture(page, testInfo, "bundled-before-download");
          await dialog.getByRole("button", { name: t.stints.preparation.confirm }).click();
          await expect(
            dialog.getByRole("status").filter({ hasText: t.stints.preparation.phases.installing }),
          ).toBeVisible();
          await expect(
            dialog.getByRole("progressbar", { name: t.stints.preparation.progress }),
          ).toHaveAttribute("aria-valuetext", t.stints.preparation.phases.installing);
          await expect(
            dialog.getByText(t.stints.preparation.preparing, { exact: true }),
          ).toBeVisible();
          await expect(dialog.getByText("Codex 0.159.3", { exact: false })).toBeVisible();
          const progress = dialog.getByRole("progressbar", { name: t.stints.preparation.progress });
          const spinner = progress.locator("svg");
          const spinnerBox = await spinner.boundingBox();
          const labelBox = await dialog.locator("[data-preparation-label]").boundingBox();
          expect(spinnerBox).not.toBeNull();
          expect(labelBox).not.toBeNull();
          if (spinnerBox && labelBox)
            expect(
              Math.abs(spinnerBox.y + spinnerBox.height / 2 - labelBox.y - labelBox.height / 2),
            ).toBeLessThanOrEqual(1);
          if (spinnerBox && labelBox)
            expect(spinnerBox.x + spinnerBox.width).toBeLessThan(labelBox.x);
          await expect(progress).not.toHaveAttribute("aria-valuenow");
          await expect(spinner).toHaveCSS("animation-name", "spin");
          await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
          await expect(spinner).toHaveCSS("animation-name", "none");
          await capture(page, testInfo, "downloading-reduced-motion");
          await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
          await capture(page, testInfo, "downloading");
          await dialog.getByRole("button", { name: t.stints.preparation.cancel }).click();
          await expect(
            dialog.getByText(t.stints.preparation.cancelled, { exact: true }),
          ).toBeVisible();
          await capture(page, testInfo, "cancelled");
          await dialog.getByRole("button", { name: t.stints.preparation.retry }).click();
          await expect(
            dialog.getByText(`${t.stints.preparation.source}: ${t.stints.preparation.installed}`, {
              exact: true,
            }),
          ).toBeVisible();
          await dialog.getByRole("button", { name: t.stints.preparation.confirm }).click();
          await page.evaluate(() =>
            window.dispatchEvent(new CustomEvent("fixture-preparation", { detail: "failure" })),
          );
          await expect(
            dialog.getByRole("alert").filter({ hasText: "Fixture offline preparation failure" }),
          ).toBeVisible();
          await capture(page, testInfo, "failed-retry");
          await dialog.getByRole("button", { name: t.stints.preparation.retry }).click();
          await dialog.getByRole("button", { name: t.stints.preparation.confirm }).click();
          for (const phase of ["verifying", "smoke", "ready"] as const) {
            await page.evaluate(
              (phase) =>
                window.dispatchEvent(new CustomEvent("fixture-preparation", { detail: phase })),
              phase,
            );
            await expect(
              dialog.getByRole("status").filter({
                hasText: t.stints.preparation.phases[phase === "ready" ? "smoke" : phase],
              }),
            ).toBeVisible();
            await capture(page, testInfo, phase);
          }
          await page.evaluate(() =>
            window.dispatchEvent(new CustomEvent("fixture-preparation", { detail: "agent-ready" })),
          );
          await expect(
            dialog.getByText(t.stints.preparation.states.ready, { exact: true }),
          ).toBeVisible();
          await expect(dialog.getByRole("progressbar")).toHaveCount(0);
          await capture(page, testInfo, "confirmed-installed-ready");
          await page.evaluate(() =>
            window.dispatchEvent(new CustomEvent("fixture-preparation", { detail: "success" })),
          );
          await expect(dialog).toBeHidden();
          await expect(trigger).toBeFocused();
        });
      });
    }
  }
}
