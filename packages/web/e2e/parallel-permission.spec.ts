// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";
import { summarizeStint, updateActiveStints } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { ticketStintFixture } from "../src/ticket-stint-fixture";
import { stubLanguagePreference } from "./support/language-preference";

test("permission remains selected when a parallel ticket finishes", async ({ page }) => {
  const { snapshot, item, permission, question, plan, busy } = ticketStintFixture();
  const running = [permission, question, plan, busy];
  let update = () => {};
  await stubLanguagePreference(page, "en");
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.route("**/api/stints/previous", (route) => route.fulfill({ json: {} }));
  await page.route(`**/api/stints/${permission.id}/settings`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      setting: "permissionLevel",
      value: "autonomous",
    });
    for (const stint of running) {
      stint.events.push({
        type: "other",
        kind: "settings_requested",
        update: { setting: "permissionLevel", value: "autonomous" },
      });
    }
    item.permissionLevel = "autonomous";
    for (const stint of running) Object.assign(item, updateActiveStints(item, stint));
    item.stints = item.stints.map((summary) => {
      const stint = running.find(({ id }) => id === summary.id);
      return stint ? summarizeStint(stint) : summary;
    });
    await route.fulfill({ status: 202, json: {} });
    update();
  });
  await page.routeWebSocket("**/api/live", (socket) => {
    update = () => socket.send(JSON.stringify(snapshot));
    update();
  });
  await page.goto("/?view=pipeline&item=recovery");
  const control = page.getByRole("button", {
    name: en.conversation.settingsPermission,
    exact: true,
  });
  await control.click();
  await page
    .getByRole("menuitemradio", {
      name: `${en.stints.permissionLevels.autonomous} ${en.stints.modelPicker.permissionDescriptions.autonomous}`,
      exact: true,
    })
    .click();
  await expect(control).toContainText(en.stints.permissionLevels.autonomous);
  permission.status = "finished";
  permission.endedAt = "2026-10-26T11:00:00Z";
  Object.assign(item, updateActiveStints(item, permission));
  item.stints = item.stints.map((stint) =>
    stint.id === permission.id ? summarizeStint(permission) : stint,
  );
  update();
  await expect(page.locator("[data-ticket-target]")).toContainText(en.stints.briefTicket(4));
  await expect(control).toContainText(en.stints.permissionLevels.autonomous);
});
