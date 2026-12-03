// SPDX-License-Identifier: Apache-2.0
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

// A commit identifies the complete history. Unusual Git layouts fall back to Git itself.
function identityReader(directory: string): ((ref?: string) => string | undefined) | undefined {
  if (
    [
      "GIT_DIR",
      "GIT_COMMON_DIR",
      "GIT_WORK_TREE",
      "GIT_OBJECT_DIRECTORY",
      "GIT_ALTERNATE_OBJECT_DIRECTORIES",
      "GIT_SHALLOW_FILE",
      "GIT_REPLACE_REF_BASE",
      "GIT_NAMESPACE",
      "GIT_CONFIG",
      "GIT_CONFIG_GLOBAL",
      "GIT_CONFIG_SYSTEM",
      "GIT_CONFIG_COUNT",
      "GIT_CONFIG_PARAMETERS",
    ].some((name) => process.env[name])
  )
    return;
  try {
    const dotGit = join(directory, ".git");
    const metadata = lstatSync(dotGit);
    const link = metadata.isDirectory() ? undefined : readFileSync(dotGit, "utf8").trim();
    if (link !== undefined && !link.startsWith("gitdir: ")) return;
    const gitdir = link === undefined ? dotGit : resolve(directory, link.slice(8));
    const commonPath = join(gitdir, "commondir");
    const common = lstatSync(commonPath, { throwIfNoEntry: false })
      ? resolve(gitdir, readFileSync(commonPath, "utf8").trim())
      : gitdir;
    if (
      lstatSync(join(common, "shallow"), { throwIfNoEntry: false }) ||
      lstatSync(join(common, "info", "grafts"), { throwIfNoEntry: false }) ||
      (lstatSync(join(common, "refs", "replace"), { throwIfNoEntry: false }) &&
        readdirSync(join(common, "refs", "replace")).length)
    )
      return;
    const packedPath = join(common, "packed-refs");
    const packed = lstatSync(packedPath, { throwIfNoEntry: false })
      ? readFileSync(packedPath, "utf8")
      : "";
    if (/ refs\/replace\//m.test(packed)) return;
    return (ref?: string) => {
      try {
        let value = ref ? `ref: ${ref}` : readFileSync(join(gitdir, "HEAD"), "utf8").trim();
        for (let depth = 0; value.startsWith("ref: ") && depth < 8; depth++) {
          const target = value.slice(5);
          if (!/^refs\/[a-zA-Z0-9._/-]+$/.test(target) || target.split("/").includes("..")) return;
          const file = join(common, target);
          value = lstatSync(file, { throwIfNoEntry: false })
            ? readFileSync(file, "utf8").trim()
            : (packed
                .split("\n")
                .find((line) => line.endsWith(` ${target}`))
                ?.split(" ")[0] ?? "");
        }
        return /^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(value) ? value : undefined;
      } catch {
        return undefined;
      }
    };
  } catch {
    return;
  }
}

export const headIdentity = (directory: string) => identityReader(directory)?.();
export const refIdentity = (directory: string, ref: string) => identityReader(directory)?.(ref);
export const refIdentities = (directory: string, refs: readonly string[]) => {
  const read = identityReader(directory);
  return new Map(refs.map((ref) => [ref, read?.(ref)]));
};

export function branchIdentity(directory: string): string | undefined {
  if (!headIdentity(directory)) return undefined;
  try {
    const dotGit = join(directory, ".git");
    const stat = lstatSync(dotGit);
    const link = stat.isDirectory() ? undefined : readFileSync(dotGit, "utf8").trim();
    if (link !== undefined && !link.startsWith("gitdir: ")) return undefined;
    const gitdir = link === undefined ? dotGit : resolve(directory, link.slice(8));
    const value = readFileSync(join(gitdir, "HEAD"), "utf8").trim();
    if (/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(value)) return "HEAD";
    if (!value.startsWith("ref: refs/heads/")) return undefined;
    const branch = value.slice("ref: refs/heads/".length);
    if (!/^[a-zA-Z0-9._/-]+$/.test(branch) || branch.split("/").includes("..")) return undefined;
    const commonFile = join(gitdir, "commondir");
    const common = lstatSync(commonFile, { throwIfNoEntry: false })
      ? resolve(gitdir, readFileSync(commonFile, "utf8").trim())
      : gitdir;
    const headRef = join(common, "refs/heads", branch);
    if (
      lstatSync(headRef, { throwIfNoEntry: false }) &&
      readFileSync(headRef, "utf8").startsWith("ref: ")
    )
      return undefined;
    const conflicts = [
      `refs/${branch}`,
      `refs/tags/${branch}`,
      `refs/remotes/${branch}`,
      `refs/remotes/${branch}/HEAD`,
    ];
    if (conflicts.some((ref) => lstatSync(join(common, ref), { throwIfNoEntry: false })))
      return undefined;
    const packedFile = join(common, "packed-refs");
    if (lstatSync(packedFile, { throwIfNoEntry: false })) {
      const lines = readFileSync(packedFile, "utf8").split("\n");
      if (lines.some((line) => conflicts.some((ref) => line.endsWith(` ${ref}`)))) return undefined;
    }
    return branch;
  } catch {
    return undefined;
  }
}
