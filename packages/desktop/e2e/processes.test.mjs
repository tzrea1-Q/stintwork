// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findProcesses, searchProcesses } from "./processes.mjs";

test("selects marked orphans and rejects reused or unrelated pids", () => {
  const output = [
    "10 1 node /tmp/run/server.mjs HOME=/tmp/run STINTWORK_E2E_RUN=abc",
    "11 1 node child HOME=/tmp/run STINTWORK_E2E_RUN=abc",
    "12 1 node /elsewhere HOME=/tmp/run STINTWORK_E2E_RUN=abc",
    "13 1 node child HOME=/tmp/run STINTWORK_E2E_RUN=other",
  ].join("\n");
  assert.deepEqual(
    findProcesses(new Set([10, 12]), "/tmp/run", "abc", output).map((p) => p.pid),
    [10, 11],
  );
});

test("finds a real node child and ignores an unrelated child", async () => {
  const dir = await mkdtemp(join(tmpdir(), "process-test-"));
  const script = join(dir, "wait.mjs");
  await writeFile(script, "setInterval(() => {}, 1000);\n");
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, HOME: dir, STINTWORK_E2E_RUN: "test-unique" },
  });
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  try {
    await Promise.all([once(child, "spawn"), once(other, "spawn")]);
    const found = searchProcesses(new Set([child.pid, other.pid]), dir, "test-unique");
    assert.deepEqual(
      found.map((p) => p.pid),
      [child.pid],
    );
  } finally {
    child.kill();
    other.kill();
    await Promise.all([once(child, "exit"), once(other, "exit")]);
    await rm(dir, { recursive: true, force: true });
  }
});
