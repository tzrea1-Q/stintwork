// SPDX-License-Identifier: Apache-2.0
import type { Page } from "@playwright/test";

export async function stubLanguagePreference(page: Page, initial?: "en" | "zh-CN") {
  const writes: unknown[] = [];
  let preference = initial;
  await page.route("**/api/project/language", async (route) => {
    if (route.request().method() === "POST") {
      const body: unknown = route.request().postDataJSON();
      writes.push(body);
      if (
        body &&
        typeof body === "object" &&
        "language" in body &&
        (body.language === "en" || body.language === "zh-CN")
      )
        preference = body.language;
      await route.fulfill({ status: 200, json: body });
    } else if (initial !== undefined) {
      await route.fulfill({ json: { language: preference } });
    } else {
      await route.fallback();
    }
  });
  return writes;
}
