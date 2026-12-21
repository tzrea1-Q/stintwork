// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { githubRemoteReader } from "./github-remote.js";

test("reads origin and refreshes when the common config changes", () => {
  const root = mkdtempSync(join(tmpdir(), "github-remote-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  try {
    git("init");
    const read = githubRemoteReader(root);
    expect(read()).toBe(false);
    git("remote", "add", "origin", "https://example.com/a/b.git");
    expect(read()).toBe(false);
    git("remote", "set-url", "origin", "git@github.com:owner/repository.git");
    expect(read()).toBe(true);
    git("remote", "remove", "origin");
    expect(read()).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
