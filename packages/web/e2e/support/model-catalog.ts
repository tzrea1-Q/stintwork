// SPDX-License-Identifier: Apache-2.0
import type { Page } from "@playwright/test";

export async function stubModelCatalog(page: Page) {
  await page.route("**/api/agents/models", (route) => route.fulfill({ json: { agents: {} } }));
  await page.route("**/api/agents/*/models", (route) => route.fulfill({ json: { catalog: null } }));
}
