// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url)));
const extensions = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".css",
  ".html",
]);
const excludedDirectories = new Set([
  "node_modules",
  "dist",
  "coverage",
  "release",
  "prototype",
  "spikes",
]);
const missing = [];
let checked = 0;

function hasLicenceHeader(source, extension) {
  const block = source.match(
    extension === ".html" ? /^\s*<!--([\s\S]*?)-->/ : /^\s*\/\*([\s\S]*?)\*\//,
  );
  let comment = block?.[1].replace(/^[ \t]*\*[ \t]?/gm, "");
  if (!block && extension !== ".html" && extension !== ".css") {
    const leadingLines = source.trimStart().match(/^\/\/[^\r\n]*(?:\r?\n[ \t]*\/\/[^\r\n]*)*/);
    comment = leadingLines?.[0].replace(/^[ \t]*\/\//gm, "");
  }
  if (!comment) return false;
  const lines = comment
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim());
  const [licence, copyright, origin = ""] = lines;
  const apache = "SPDX-License-Identifier: Apache-2.0";
  if (licence !== `${apache} AND MIT`) return block ? lines.includes(apache) : licence === apache;
  return (
    copyright === "SPDX-FileCopyrightText: 2026 T3 Tools Inc." &&
    /^Adapted from pingdotgg\/t3code (?!\/)[^<>\r\n]*[^/<>\s] @ [0-9a-f]{40}$/.test(origin)
  );
}

function checkDirectory(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) =>
    left.name.localeCompare(right.name),
  )) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!excludedDirectories.has(entry.name)) checkDirectory(path);
      continue;
    }
    const extension = extname(entry.name);
    if (!entry.isFile() || !extensions.has(extension)) continue;
    checked++;
    const source = readFileSync(path, "utf8")
      .replace(/^\uFEFF/, "")
      .replace(/^#![^\r\n]*(?:\r?\n|$)/, "");
    if (!hasLicenceHeader(source, extension)) missing.push(relative(root, path));
  }
}

checkDirectory(join(root, "packages"));
if (missing.length || !checked) {
  console.error(
    missing.length
      ? `Missing or invalid licence header (see ADR 0026):\n${missing.join("\n")}`
      : "No package source files found.",
  );
  process.exitCode = 1;
} else {
  console.log(`Licence headers: checked ${checked} package source files.`);
}
