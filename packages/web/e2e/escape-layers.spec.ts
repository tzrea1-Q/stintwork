// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { claudeProfile, codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

test("immediate Escape closes nested pickers and returns focus", async ({ page }) => {
  const { snapshot } = largeRequestFixture();
  snapshot.workItems = [];
  snapshot.attentionItems = [];
  snapshot.agents = [codexProfile, claudeProfile];
  const entry = (model: string, name: string) => ({
    options: [
      { id: "model", name: "Model", currentValue: model, options: [{ value: model, name }] },
      {
        id: "reasoning_effort",
        name: "Effort",
        currentValue: "low",
        options: [
          { value: "low", name: "Low" },
          { value: "high", name: "High" },
        ],
      },
    ],
    effortsByModel: {},
    probedAt: "2026-01-01",
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), "light");
  await stubLanguagePreference(page, "en");
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  let connected = false;
  await page.routeWebSocket("**/api/live", (socket) => {
    connected = true;
    socket.send(JSON.stringify(snapshot));
  });
  await page.route("**/api/agents/models", (route) =>
    route.fulfill({
      json: {
        agents: {
          codex: entry("codex-model", "GPT-5.5"),
          claude: entry("claude-model", "Claude Opus 5.5"),
        },
        lastChoice: { agent: "claude", model: "claude-model" },
      },
    }),
  );
  await page.route("**/api/work-items/preview", (route) =>
    route.fulfill({ json: { slug: "new-item" } }),
  );
  await page.goto("/?view=pipeline");
  await expect.poll(() => connected).toBe(true);
  await expect(
    page.getByRole("button", { name: en.board.createWorkItem, exact: true }),
  ).toBeVisible();
  await page.keyboard.press("c");
  const dialog = page.getByRole("dialog", { name: en.planning.create.title });

  for (const label of [en.stints.modelPicker.model, en.conversation.settingsPermission]) {
    const button = dialog.getByRole("button", { name: label, exact: true });
    await expect(button).toBeVisible();
    // Press Escape as soon as the picker's content is in the DOM: after React commits it, but
    // before Radix re-renders its layers and moves the Escape listener to the new top layer.
    await page.evaluate(
      (name) =>
        new Promise<void>((resolve) => {
          const button = Array.from(document.querySelectorAll('[role="dialog"] button')).find(
            (element) => element.getAttribute("aria-label") === name,
          ) as HTMLElement;
          const observer = new MutationObserver(() => {
            if (!document.querySelector("[data-radix-popper-content-wrapper]")) return;
            observer.disconnect();
            (document.activeElement ?? document.body).dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
            );
            resolve();
          });
          observer.observe(document.body, { childList: true, subtree: true });
          button.focus();
          if (name === "Model") button.click();
          else
            button.dispatchEvent(
              new PointerEvent("pointerdown", {
                bubbles: true,
                cancelable: true,
                button: 0,
                ctrlKey: false,
              }),
            );
        }),
      label,
    );
    await expect(dialog).toBeVisible();
    if (label === en.stints.modelPicker.model)
      await expect(page.getByRole("searchbox", { name: en.stints.modelPicker.search })).toHaveCount(
        0,
      );
    else await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();
  }
});
