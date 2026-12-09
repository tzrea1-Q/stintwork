// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isProjectMemoryPath } from "@stintwork/core";

type Content = { mode: string; bytes: Buffer } | null;
export type CloseStageProposal = {
  path: string;
  kind: "added" | "modified" | "deleted";
  hash: string;
  before: string | null;
  after: string | null;
};

function git(root: string, args: string[], buffer = false): Buffer {
  return execFileSync("git", ["--literal-pathspecs", ...args], {
    cwd: root,
    maxBuffer: 16 * 1024 * 1024,
    ...(buffer ? {} : { stdio: ["ignore", "pipe", "pipe"] }),
  });
}

function committed(root: string, commit: string, path: string): Content {
  const entry = git(root, ["ls-tree", "-z", commit, "--", path]).toString();
  if (!entry) return null;
  const match = /^(100644|100755) blob ([a-f\d]+)\t/.exec(entry);
  if (!match) throw new Error(`Memory path is not a regular file: ${path}`);
  return { mode: match[1], bytes: git(root, ["cat-file", "blob", match[2]], true) };
}

function current(root: string, path: string): Content {
  let absolute = root;
  const parts = path.split("/");
  for (const part of parts.slice(0, -1)) {
    absolute = join(absolute, part);
    const parent = lstatSync(absolute, { throwIfNoEntry: false });
    if (!parent) return null;
    if (!parent.isDirectory() || parent.isSymbolicLink())
      throw new Error(`Memory path has an unsafe parent: ${path}`);
  }
  absolute = join(absolute, parts.at(-1) as string);
  const stat = lstatSync(absolute, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new Error(`Memory path is not a regular file: ${path}`);
  return { mode: stat.mode & 0o111 ? "100755" : "100644", bytes: readFileSync(absolute) };
}

function hash(content: Content) {
  return createHash("sha256")
    .update(content ? `${content.mode}\0` : "deleted\0")
    .update(content?.bytes ?? "")
    .digest("hex");
}

/** Compare base with either the worktree or an immutable checkpoint, including untracked files. */
export function closeStageProposals(
  root: string,
  base: string,
  checkpoint?: string,
): CloseStageProposal[] {
  if (
    !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(base) ||
    (checkpoint && !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(checkpoint))
  )
    throw new Error("Invalid commit");
  const paths = git(root, [
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    base,
    ...(checkpoint ? [checkpoint] : []),
    "--",
  ])
    .toString()
    .split("\0");
  if (!checkpoint)
    paths.push(
      ...git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).toString().split("\0"),
    );
  return [...new Set(paths)]
    .filter(isProjectMemoryPath)
    .sort()
    .flatMap((path) => {
      const before = committed(root, base, path);
      const after = checkpoint ? committed(root, checkpoint, path) : current(root, path);
      if (hash(before) === hash(after)) return [];
      return [
        {
          path,
          kind: before
            ? after
              ? ("modified" as const)
              : ("deleted" as const)
            : ("added" as const),
          hash: hash(after),
          before: before?.bytes.toString("utf8") ?? null,
          after: after?.bytes.toString("utf8") ?? null,
        },
      ];
    });
}
