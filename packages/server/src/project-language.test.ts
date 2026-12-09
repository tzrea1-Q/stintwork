// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { expect, test } from "vitest";
import { addProjectLanguageRoute, readProjectLanguage } from "./project-language.js";

test("project language persists locally, validates input, and tolerates unavailable storage", async () => {
  const root = mkdtempSync(join(tmpdir(), "stint-language-"));
  try {
    const app = new Hono();
    addProjectLanguageRoute(app, root);
    expect(readProjectLanguage(root)).toBeNull();
    const post = (language: unknown) =>
      app.request("/api/project/language", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language }),
      });
    expect((await post("fr")).status).toBe(400);
    expect((await post("zh-CN")).status).toBe(200);
    expect(readProjectLanguage(root)).toBe("zh-CN");
    expect(readFileSync(join(root, ".stintwork/local/.gitignore"), "utf8")).toBe("*\n");
    writeFileSync(join(root, ".stintwork/local/language.json"), "broken");
    expect(readProjectLanguage(root)).toBeNull();
    expect((await post("en")).status).toBe(200);
    expect((await (await app.request("/api/project/language")).json()).language).toBe("en");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
