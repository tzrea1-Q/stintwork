// SPDX-License-Identifier: Apache-2.0

import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { CoreTextError } from "@stintwork/core";

export type RiskyPath = {
  path: string;
  reasons: ("likely-secret" | "large-file" | "generated-directory")[];
  blob: string;
};

export function riskyPathReasons(path: string, size: number): RiskyPath["reasons"] {
  const reasons: RiskyPath["reasons"] = [];
  // ponytail: filename heuristics, not a content scanner; use a dedicated scanner if stronger detection is needed.
  if (
    path
      .split("/")
      .some((part) =>
        /^(?:\.env|id_rsa)|\.(?:pem|key)$|(?:^|[._-])(?:credentials?|tokens?|secrets?)(?:$|[._-])/i.test(
          part,
        ),
      )
  )
    reasons.push("likely-secret");
  if (size > 1024 * 1024) reasons.push("large-file");
  if (
    path
      .split("/")
      .slice(0, -1)
      .some((part) => ["node_modules", "dist", "build", "coverage"].includes(part))
  )
    reasons.push("generated-directory");
  return reasons;
}

function git(root: string, args: string[], input?: string) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
    timeout: 10_000,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    input,
  });
}

function commitRef(commit: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))
    throw new CoreTextError({ code: "git.invalidCommit" });
  return commit;
}

/** Read only path, object identity and size; never read blob contents. */
export function scanRiskyPaths(root: string, base: string | null, head: string): RiskyPath[] {
  const fields = git(root, [
    ...(base === null ? ["diff-tree", "--root", "--no-commit-id", "-r"] : ["diff"]),
    "--raw",
    "--no-abbrev",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--diff-filter=AMT",
    "-z",
    ...(base === null ? [] : [commitRef(base)]),
    commitRef(head),
    "--",
  ]).split("\0");
  const paths: { path: string; blob: string }[] = [];
  for (let index = 0; index < fields.length - 1; index += 2) {
    const metadata = /^:\d+ \d+ [a-f0-9]+ ([a-f0-9]+) [AMT]$/.exec(fields[index]);
    if (!metadata) throw new CoreTextError({ code: "git.riskyMetadata" });
    paths.push({ path: fields[index + 1], blob: metadata[1] });
  }
  const sizes = paths.length
    ? git(
        root,
        ["cat-file", "--batch-check=%(objectsize)"],
        `${paths.map(({ blob }) => blob).join("\n")}\n`,
      )
        .trim()
        .split("\n")
    : [];
  return paths.flatMap(({ path, blob }, index): RiskyPath[] => {
    const size = Number(sizes[index]);
    if (!Number.isFinite(size)) throw new CoreTextError({ code: "git.riskySize" });
    const reasons = riskyPathReasons(path, size);
    return reasons.length ? [{ path, reasons, blob }] : [];
  });
}

export function committedRiskyPaths(root: string, base: string, head = "HEAD") {
  const warnings = new Map<
    string,
    {
      path: string;
      reasons: RiskyPath["reasons"];
      excluded: false;
      committed: true;
      commits: string[];
    }
  >();
  const target =
    head === "HEAD" ? git(root, ["rev-parse", "--verify", "HEAD"]).trim() : commitRef(head);
  const commits = git(root, [
    "rev-list",
    "--reverse",
    "--parents",
    `${commitRef(base)}..${target}`,
    "--",
  ]).trim();
  const entries = commits ? commits.split("\n") : [];
  const mergeCheckpoints = new Map<string, Map<string, string>>();
  const mergedMainCommits = new Set<string>();
  if (entries.some((entry) => entry.split(" ").length === 3)) {
    for (const entry of entries) {
      const [commit, ...parents] = entry.split(" ");
      if (
        parents.length !== 2 ||
        !git(root, ["show", "-s", "--format=%s", commit]).startsWith("Checkpoint: stint ")
      )
        continue;
      const blobs = new Map<string, string>();
      for (const line of git(root, ["ls-tree", "-r", "-z", "--full-tree", parents[1]])
        .split("\0")
        .filter(Boolean)) {
        const match = /^\d+ blob ([a-f0-9]+)\t([\s\S]*)$/.exec(line);
        if (match) blobs.set(match[2], match[1]);
      }
      mergeCheckpoints.set(commit, blobs);
      for (const merged of git(root, ["rev-list", parents[1], `^${parents[0]}`])
        .trim()
        .split("\n"))
        if (merged) mergedMainCommits.add(merged);
    }
  }
  for (const entry of entries) {
    const [commit, ...parents] = entry.split(" ");
    if (mergedMainCommits.has(commit)) continue;
    for (const parent of parents.length
      ? mergeCheckpoints.has(commit)
        ? [parents[0]]
        : parents
      : [null]) {
      for (const { path, reasons, blob } of scanRiskyPaths(root, parent, commit)) {
        if (mergeCheckpoints.get(commit)?.get(path) === blob) continue;
        const warning = warnings.get(path) ?? {
          path,
          reasons: [],
          excluded: false,
          committed: true,
          commits: [],
        };
        warning.reasons = [...new Set([...warning.reasons, ...reasons])];
        if (!warning.commits.includes(commit)) warning.commits.push(commit);
        warnings.set(path, warning);
      }
    }
  }
  return [...warnings.values()].sort((left, right) => left.path.localeCompare(right.path));
}

export function branchRiskyPaths(
  root: string,
  slug: string,
  identities?: { main: string; branch: string },
) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  let main = identities ? commitRef(identities.main.toLowerCase()) : "HEAD";
  for (const candidate of identities ? [] : ["main", "master"]) {
    try {
      git(root, ["show-ref", "--verify", "--quiet", `refs/heads/${candidate}`]);
      main = `refs/heads/${candidate}`;
      break;
    } catch (error) {
      if ((error as { status?: number }).status !== 1) throw error;
    }
  }
  const head = identities
    ? commitRef(identities.branch.toLowerCase())
    : git(root, ["rev-parse", "--verify", `refs/heads/stintwork/${slug}^{commit}`]).trim();
  const base = git(root, ["merge-base", main, head]).trim();
  return scanRiskyPaths(root, base, head);
}

export async function branchRiskyPathsAsync(root: string, slug: string): Promise<RiskyPath[]> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  const run = async (args: string[]) =>
    (
      await promisify(execFile)("git", args, {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
        timeout: 10_000,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      })
    ).stdout;
  let main = "HEAD";
  for (const candidate of ["main", "master"]) {
    try {
      await run(["show-ref", "--verify", "--quiet", `refs/heads/${candidate}`]);
      main = `refs/heads/${candidate}`;
      break;
    } catch (error) {
      if ((error as { code?: number }).code !== 1) throw error;
    }
  }
  const head = (
    await run(["rev-parse", "--verify", `refs/heads/stintwork/${slug}^{commit}`])
  ).trim();
  const base = (await run(["merge-base", main, head])).trim();
  const fields = (
    await run([
      "diff",
      "--raw",
      "--no-abbrev",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      "--diff-filter=AMT",
      "-z",
      commitRef(base),
      commitRef(head),
      "--",
    ])
  ).split("\0");
  const paths: { path: string; blob: string }[] = [];
  for (let index = 0; index < fields.length - 1; index += 2) {
    const metadata = /^:\d+ \d+ [a-f0-9]+ ([a-f0-9]+) [AMT]$/.exec(fields[index]);
    if (!metadata) throw new CoreTextError({ code: "git.riskyMetadata" });
    paths.push({ path: fields[index + 1], blob: metadata[1] });
  }
  const sizes = paths.length
    ? await new Promise<string>((resolve, reject) => {
        const child = execFile(
          "git",
          ["cat-file", "--batch-check=%(objectsize)"],
          {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 16 * 1024 * 1024,
            timeout: 10_000,
            env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
          },
          (error, stdout) => (error ? reject(error) : resolve(stdout)),
        );
        child.stdin?.on("error", reject);
        child.stdin?.end(`${paths.map(({ blob }) => blob).join("\n")}\n`);
      })
    : "";
  const sizeLines = sizes.trim().split("\n");
  return paths.flatMap(({ path, blob }, index) => {
    const size = Number(sizeLines[index]);
    if (!Number.isFinite(size)) throw new CoreTextError({ code: "git.riskySize" });
    const reasons = riskyPathReasons(path, size);
    return reasons.length ? [{ path, reasons, blob }] : [];
  });
}
