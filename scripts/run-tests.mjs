// SPDX-License-Identifier: Apache-2.0
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const env = { ...process.env };
let report;
if (args.length === 0) {
  report = resolve("node_modules/.cache/stintwork/failed-tests.json");
  env.STINTWORK_TEST_REPORT = report;
  rmSync(report, { force: true });
  args.push("--reporter=default", "--reporter=./scripts/failed-tests-reporter.mjs");
  // Naming reporters drops the one Vitest adds by itself on GitHub.
  if (process.env.GITHUB_ACTIONS === "true") args.push("--reporter=github-actions");
}
const child = spawn(process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...args], {
  env,
  stdio: "inherit",
});
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    interrupted = true;
    child.kill(signal);
  });
}
child.on("error", () => {
  if (report) rmSync(report, { force: true });
  process.exitCode = 1;
});
child.on("close", (code) => {
  if ((interrupted || code === null) && report) rmSync(report, { force: true });
  process.exitCode = interrupted ? 1 : (code ?? 1);
});
