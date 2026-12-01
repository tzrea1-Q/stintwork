// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { ensureLocalIgnore } from "./stint-repo-writes.js";

export type Language = "en" | "zh-CN";
export function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "zh-CN";
}
export function readProjectLanguage(root: string): Language | null {
  try {
    const path = join(root, ".stintwork/local/language.json");
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isLanguage(value) ? value : null;
  } catch {
    return null;
  }
}
export function addProjectLanguageRoute(app: Hono, root: string) {
  app.get("/api/project/language", (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({ language: readProjectLanguage(root) });
  });
  app.post("/api/project/language", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin) return context.json({}, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({}, 400);
    const body: unknown = await context.req.json().catch(() => null);
    if (!body || typeof body !== "object" || !("language" in body) || !isLanguage(body.language))
      return context.json({}, 400);
    let temporary = "";
    try {
      ensureLocalIgnore(root);
      const path = join(root, ".stintwork/local/language.json");
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (stat && (!stat.isFile() || stat.isSymbolicLink()))
        throw new Error("Invalid language preference file");
      temporary = `${path}-${randomUUID()}`;
      writeFileSync(temporary, `${JSON.stringify(body.language)}\n`, { flag: "wx", mode: 0o600 });
      renameSync(temporary, path);
      return context.json({ language: body.language });
    } catch {
      return context.json({}, 503);
    } finally {
      if (temporary) rmSync(temporary, { force: true });
    }
  });
}
