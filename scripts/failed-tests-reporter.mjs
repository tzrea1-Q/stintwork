// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// The caller supplies a private report path; ordinary focused Vitest runs have no reporter.
export default class FailedTestsReporter {
  onTestRunStart() {
    this.path = process.env.STINTWORK_TEST_REPORT;
    if (this.path) rmSync(this.path, { force: true });
  }

  onTestRunEnd(modules, errors, reason) {
    if (!this.path) return;
    const tests = [];
    let otherFailure = errors.length > 0 || reason === "interrupted";
    for (const module of modules) {
      if (module.errors().length || [...module.children.allSuites()].some((s) => s.errors().length))
        otherFailure = true;
      const entities = [module, ...module.children.allSuites(), ...module.children.allTests()];
      if (
        entities.some((entity) =>
          Object.values(entity.task?.result?.hooks ?? {}).some((state) => state !== "pass"),
        )
      )
        otherFailure = true;
      for (const test of module.children.allTests()) {
        const names = [test.name];
        for (let parent = test.parent; parent.type !== "module"; parent = parent.parent)
          names.unshift(parent.name);
        tests.push({
          project: test.project.name,
          file: module.moduleId,
          name: names.join(" > "),
          patternName: names.join(" "),
          state: test.result().state,
        });
      }
      if (
        module.state() === "failed" &&
        ![...module.children.allTests()].some((t) => t.result().state === "failed")
      )
        otherFailure = true;
    }
    if (reason === "failed" && !tests.some((t) => t.state === "failed")) otherFailure = true;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify({ version: 1, reason, otherFailure, tests }));
  }
}
