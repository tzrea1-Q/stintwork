// SPDX-License-Identifier: Apache-2.0
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { indexStints } from "@stintwork/core";
import { expect, test } from "vitest";
import { createNodeRepoFiles } from "./repo-files.js";

test("stint cache follows appends, torn lines, truncation, and replacement", () => {
  const root = mkdtempSync(join(tmpdir(), "stint-cache-"));
  try {
    const directory = join(root, ".stintwork/local/stints");
    mkdirSync(directory, { recursive: true });
    const path = join(directory, "s.jsonl");
    const started = JSON.stringify({
      type: "started",
      at: "2026-01-01",
      stint: {
        id: "s",
        workItem: "item",
        stage: "clarify",
        ticket: null,
        agent: "codex",
        worktree: { path: root, branch: "branch" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "" },
      },
    });
    const event = JSON.stringify({
      type: "event",
      at: "2026-01-02",
      event: { type: "developer_message", id: "one", text: "hello" },
    });
    const files = createNodeRepoFiles(root);
    const verify = () => {
      const reference = indexStints({ list: files.list, read: files.read });
      expect(indexStints(files)).toEqual(reference);
    };
    writeFileSync(path, `${started}\n`);
    verify();
    verify();
    appendFileSync(path, `${event}\n`);
    verify();
    const first = indexStints(files).stints[0];
    expect(first.events).toHaveLength(1);
    first.events.length = 0;
    verify();
    appendFileSync(path, '{"type":');
    verify();
    appendFileSync(path, '"bad"}\n');
    verify();
    writeFileSync(path, `${started}\n`);
    verify();
    writeFileSync(`${path}.new`, `${started.replace('"codex"', '"claude"')}\n${event}\n`);
    renameSync(`${path}.new`, path);
    verify();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
