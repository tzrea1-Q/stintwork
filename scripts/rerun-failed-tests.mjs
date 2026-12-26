// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

const reportPath = resolve("node_modules/.cache/stintwork/failed-tests.json");
let report;
try {
  report = JSON.parse(readFileSync(reportPath, "utf8"));
} catch {
  console.error("Cannot retry: no complete test report.");
  process.exit(1);
}
const failures = Array.isArray(report.tests)
  ? report.tests.filter((t) => t.state === "failed")
  : [];
if (
  report.version !== 1 ||
  report.reason !== "failed" ||
  report.otherFailure !== false ||
  failures.length === 0 ||
  failures.length > 10 ||
  failures.some((t) => !t.file || !t.project || !t.name || !t.patternName)
) {
  console.error(
    "Cannot retry: the report contains other failures, no failed tests, or more than 10 failed tests.",
  );
  process.exit(1);
}
const root = realpathSync(process.cwd());
for (const test of report.tests) {
  try {
    if (typeof test.file !== "string") throw new Error();
    const path = relative(root, realpathSync(resolve(root, test.file)));
    if (
      !path ||
      path === ".." ||
      path.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) ||
      isAbsolute(path)
    )
      throw new Error();
  } catch {
    console.error("Cannot retry: test file is outside the current directory or unavailable.");
    process.exit(1);
  }
}
const temp = mkdtempSync(join(tmpdir(), "stintwork-test-retry-"));
let failed = false;
try {
  for (const test of failures) {
    const output = join(temp, "report.json");
    rmSync(output, { force: true });
    const escaped = test.patternName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const child = spawnSync(
      process.execPath,
      [
        "node_modules/vitest/vitest.mjs",
        "run",
        test.file,
        "--project",
        test.project,
        "--no-file-parallelism",
        "--testNamePattern",
        `^${escaped}$`,
        "--reporter=default",
        "--reporter=./scripts/failed-tests-reporter.mjs",
      ],
      { stdio: "inherit", env: { ...process.env, STINTWORK_TEST_REPORT: output } },
    );
    let result;
    try {
      result = JSON.parse(readFileSync(output, "utf8"));
    } catch {}
    const matched =
      result?.tests?.filter(
        (t) =>
          t.project === test.project &&
          t.file === test.file &&
          t.name === test.name &&
          t.state === "passed",
      ) ?? [];
    const ok =
      child.status === 0 &&
      result?.reason === "passed" &&
      !result.otherFailure &&
      matched.length === 1 &&
      result.tests.filter((t) => t.state === "passed").length === 1;
    console.log(
      `${ok ? "Passed alone" : "Failed again or did not run"}: ${test.project} ${test.file} ${test.name}`,
    );
    if (!ok) failed = true;
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
