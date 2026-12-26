// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("failed test reports and refusals", async () => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-retry-test-"));
  try {
    mkdirSync(join(root, "node_modules"));
    symlinkSync(resolve("node_modules/vitest"), join(root, "node_modules/vitest"), "dir");
    cpSync(resolve("scripts"), join(root, "scripts"), { recursive: true });
    writeFileSync(
      join(root, "vitest.config.mjs"),
      "export default {test:{name:'fixture',include:['*.test.mjs']}}\n",
    );
    const run = (script) =>
      spawnSync(process.execPath, [`scripts/${script}.mjs`], { cwd: root, encoding: "utf8" });
    const report = join(root, "node_modules/.cache/stintwork/failed-tests.json");
    assert.notEqual(run("rerun-failed-tests").status, 0);
    writeFileSync(
      join(root, "a.test.mjs"),
      `import {test,expect,describe} from 'vitest'; import {existsSync,writeFileSync} from 'node:fs'; describe('suite [x]',()=>test('flaky (x)',()=>{const yes=existsSync('marker');writeFileSync('marker','');expect(yes).toBe(true)}));`,
    );
    assert.notEqual(run("run-tests").status, 0);
    const saved = readFileSync(report, "utf8");
    assert.equal(run("rerun-failed-tests").status, 0);
    assert.equal(readFileSync(report, "utf8"), saved);
    const data = JSON.parse(saved);
    for (const change of [
      { otherFailure: true },
      { reason: "interrupted" },
      { tests: [{ ...data.tests[0], file: "../outside.test.mjs" }] },
      { tests: Array(11).fill(data.tests[0]) },
    ]) {
      writeFileSync(report, JSON.stringify({ ...data, ...change }));
      assert.notEqual(run("rerun-failed-tests").status, 0);
    }
    const focused = spawnSync(process.execPath, ["scripts/run-tests.mjs", "a.test.mjs"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(focused.status, 0);
    assert.equal(
      readFileSync(report, "utf8"),
      JSON.stringify({ ...data, tests: Array(11).fill(data.tests[0]) }),
    );
    writeFileSync(report, saved);
    writeFileSync(
      join(root, "a.test.mjs"),
      "import {test,describe} from 'vitest'; describe('suite [x]',()=>test.skip('flaky (x)',()=>{}));",
    );
    assert.notEqual(run("rerun-failed-tests").status, 0);
    writeFileSync(
      join(root, "a.test.mjs"),
      "import {test,beforeEach} from 'vitest'; beforeEach(()=>{throw Error('hook')}); test('bad',()=>{});",
    );
    assert.notEqual(run("run-tests").status, 0);
    assert.equal(JSON.parse(readFileSync(report)).otherFailure, true);
    for (const hook of ["beforeAll", "afterAll", "afterEach"]) {
      writeFileSync(
        join(root, "a.test.mjs"),
        `import {test,${hook}} from 'vitest'; ${hook}(()=>{throw Error('hook')}); test('bad',()=>{});`,
      );
      assert.notEqual(run("run-tests").status, 0);
      assert.equal(JSON.parse(readFileSync(report)).otherFailure, true, hook);
    }
    writeFileSync(report, saved);
    writeFileSync(
      join(root, "a.test.mjs"),
      "import {test,describe} from 'vitest'; describe('suite [x]',()=>test('flaky (x)',()=>{throw Error('again')}));",
    );
    assert.notEqual(run("rerun-failed-tests").status, 0);
    writeFileSync(
      join(root, "a.test.mjs"),
      "import {test} from 'vitest'; test('bad',()=>{setTimeout(()=>{throw Error('unhandled')},0); return new Promise(r=>setTimeout(r,30))});",
    );
    assert.notEqual(run("run-tests").status, 0);
    assert.equal(JSON.parse(readFileSync(report)).otherFailure, true);
    writeFileSync(
      join(root, "a.test.mjs"),
      "import {test} from 'vitest'; test('crash',()=>process.exit(1));",
    );
    assert.notEqual(run("run-tests").status, 0);
    assert.notEqual(run("rerun-failed-tests").status, 0);
    writeFileSync(report, saved);
    writeFileSync(
      join(root, "a.test.mjs"),
      "import {test} from 'vitest'; import {writeFileSync} from 'node:fs'; test('slow',async()=>{writeFileSync('started',''); await new Promise(r=>setTimeout(r,30000))});",
    );
    const child = spawn(process.execPath, ["scripts/run-tests.mjs"], {
      cwd: root,
      stdio: "ignore",
    });
    const ended = new Promise((resolve) => child.on("close", resolve));
    for (let i = 0; i < 100 && !existsSync(join(root, "started")); i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(existsSync(join(root, "started")), true);
    child.kill("SIGTERM");
    assert.notEqual(await ended, 0);
    assert.notEqual(run("rerun-failed-tests").status, 0);
    writeFileSync(join(root, "a.test.mjs"), "throw Error('load');");
    assert.notEqual(run("run-tests").status, 0);
    assert.equal(JSON.parse(readFileSync(report)).otherFailure, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
