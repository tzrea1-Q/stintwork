// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { branchIdentity, headIdentity, refIdentity } from "./git-identity.js";

test("identities follow loose, packed, detached and ambiguous refs", () => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-git-identities-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    git("init", "--quiet", "--initial-branch=main");
    git(
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--allow-empty",
      "--quiet",
      "-m",
      "Initial",
    );
    const head = git("rev-parse", "HEAD");
    expect(headIdentity(root)).toBe(head);
    expect(refIdentity(root, "refs/heads/main")).toBe(head);
    expect(branchIdentity(root)).toBe("main");
    git("pack-refs", "--all");
    expect(refIdentity(root, "refs/heads/main")).toBe(head);
    git("tag", "main");
    expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe("heads/main");
    expect(branchIdentity(root)).toBeUndefined();
    git("checkout", "--quiet", "--detach");
    expect(branchIdentity(root)).toBe("HEAD");
    for (const name of ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM"]) {
      vi.stubEnv(name, "/unrelated");
      expect(headIdentity(root)).toBe(head);
      vi.unstubAllEnvs();
    }
    for (const name of ["GIT_CONFIG", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS"]) {
      vi.stubEnv(name, "1");
      expect(headIdentity(root)).toBeUndefined();
      expect(refIdentity(root, "refs/heads/main")).toBeUndefined();
      vi.unstubAllEnvs();
    }
    vi.stubEnv("GIT_DIR", "/unrelated");
    expect(headIdentity(root)).toBeUndefined();
    expect(refIdentity(root, "refs/heads/main")).toBeUndefined();
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});
