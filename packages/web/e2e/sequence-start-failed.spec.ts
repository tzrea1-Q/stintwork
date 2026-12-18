// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

test("a paused sequence prepares its agent and starts the ticket", async ({ page }) => {
  await stubLanguagePreference(page, "en");
  const { snapshot } = largeRequestFixture();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.column = "implement";
  item.activeStint = null;
  item.stints = [];
  item.sequence = {
    state: "paused",
    reason: "start-failed",
    ticket: 3,
    failure: "agent-not-prepared",
  };
  item.nextStart = {
    workItem: item.slug,
    cause: { stage: "tickets", commit: "abc" },
    targetStage: "implement",
    ticket: 3,
    agent: "codex",
    settings: { permissionLevel: "ask" },
    startId: "start",
    state: "blocked",
    attempts: [],
    lastFailure: { code: "agent-not-prepared" },
  };
  const preparation = {
    agent: "codex",
    source: "bundled",
    reason: "missing",
    phase: "selected",
    adapterVersion: "2.1.1",
    downloadBytes: 136113744,
  };
  let socket: WebSocketRoute | undefined;
  let posted: unknown;
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (connection) => {
    socket = connection;
    connection.send(JSON.stringify(snapshot));
  });
  await page.route("**/api/work-items/*/next-start/retry", (route) => {
    posted = route.request().postDataJSON();
    if (!(posted as { confirm?: boolean }).confirm)
      return route.fulfill({ status: 409, json: { code: "agent-not-prepared", preparation } });
    return route.fulfill({ status: 202, json: {} });
  });
  await page.goto(`/?view=pipeline&item=${item.slug}`);
  await expect.poll(() => !!socket).toBe(true);
  await expect(page.getByText("Ticket 03 could not start.")).toBeVisible();
  const confirm = page.getByRole("button", { name: "Prepare and start" });
  await confirm.click();
  await expect(page.getByText(/2\.1\.1/)).toBeVisible();
  await confirm.click();
  await expect.poll(() => posted).toEqual({ confirm: true, preparation });
  item.sequence = { state: "running", ticket: 3 };
  item.nextStart = undefined;
  socket?.send(JSON.stringify(snapshot));
  await expect(page.getByText("Ticket 03 could not start.")).toBeHidden();
});
