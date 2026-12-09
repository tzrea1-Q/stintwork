// SPDX-License-Identifier: Apache-2.0
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

const languages = {
  ts: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  js: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  bash: () => import("shiki/langs/bash.mjs"),
  md: () => import("shiki/langs/markdown.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  python: () => import("shiki/langs/python.mjs"),
} as const;
const aliases: Record<string, keyof typeof languages> = {
  typescript: "ts",
  javascript: "js",
  sh: "bash",
  shell: "bash",
  markdown: "md",
  yml: "yaml",
  py: "python",
};
export function languageOf(language: string): keyof typeof languages | undefined {
  const key = language.toLowerCase();
  return (
    aliases[key] ?? (Object.hasOwn(languages, key) ? (key as keyof typeof languages) : undefined)
  );
}
const cache = new Map<string, ReturnType<typeof createHighlighterCore>>();
export async function highlight(code: string, language: string, dark: boolean) {
  const key = languageOf(language);
  if (!key) return null;
  const theme = dark ? "github-dark" : "github-light";
  const cacheKey = `${key}:${theme}`;
  let highlighter = cache.get(cacheKey);
  if (!highlighter) {
    highlighter = (async () => {
      const grammar = await languages[key]();
      const extras =
        key === "tsx"
          ? [await languages.ts(), await languages.js()]
          : key === "jsx"
            ? [await languages.js()]
            : [];
      const palette = dark
        ? await import("shiki/themes/github-dark.mjs")
        : await import("shiki/themes/github-light.mjs");
      return createHighlighterCore({
        themes: [palette.default],
        langs: [...extras.map((entry) => entry.default), grammar.default],
        engine: createJavaScriptRegexEngine(),
      });
    })();
    cache.set(cacheKey, highlighter);
  }
  const instance = await highlighter;
  return instance.codeToTokens(code, {
    lang:
      key === "ts" ? "typescript" : key === "js" ? "javascript" : key === "md" ? "markdown" : key,
    theme,
  }).tokens;
}
