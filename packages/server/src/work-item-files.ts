// SPDX-License-Identifier: Apache-2.0
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { composeWorkItemFiles, type RepoFiles, type Warning } from "@stintwork/core";
import {
  listWorkItemWorktrees,
  listWorkItemWorktreesAsync,
  workItemBaseCommit,
  workItemBaseCommitAsync,
  workItemFilesDiverged,
  workItemFilesDivergedAsync,
} from "@stintwork/git";
import { createNodeRepoFiles, projectPaths } from "./repo-files.js";
import { headIdentity } from "./git-identity.js";

function within(path: string, scope: string) {
  return path === scope || path.startsWith(`${scope}${sep}`);
}

// Index v2/v3 entries identify staged state per work item; split, sparse and v4 indexes fall back to Git.
function scopedIndex(path: string, hashLength: number): Map<string, string> | undefined {
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return new Map();
    if (!stat.isFile() || stat.isSymbolicLink()) return;
    const data = readFileSync(path);
    if (data.toString("ascii", 0, 4) !== "DIRC") return;
    if (data.length < 12 + hashLength) return;
    const digest = createHash(hashLength === 20 ? "sha1" : "sha256")
      .update(data.subarray(0, -hashLength))
      .digest();
    if (!digest.equals(data.subarray(-hashLength))) return;
    const version = data.readUInt32BE(4);
    if (version !== 2 && version !== 3) return;
    const count = data.readUInt32BE(8);
    const entries = new Map<string, string[]>();
    let offset = 12;
    for (let index = 0; index < count; index++) {
      const start = offset;
      const flags = data.readUInt16BE(start + 40 + hashLength);
      offset = start + 42 + hashLength + (flags & 0x4000 ? 2 : 0);
      const end = data.indexOf(0, offset);
      if (end < 0) return;
      const name = data.toString("utf8", offset, end);
      offset = start + Math.ceil((end + 1 - start) / 8) * 8;
      if (offset > data.length - hashLength) return;
      const slug = /^\.scratch\/([a-zA-Z0-9][a-zA-Z0-9._-]*)\//.exec(name)?.[1];
      if (slug) {
        const existing = entries.get(slug) ?? [];
        existing.push(data.subarray(start, offset).toString("hex"));
        entries.set(slug, existing);
      }
    }
    while (offset < data.length - hashLength) {
      if (offset + 8 > data.length - hashLength) return;
      const signature = data.toString("ascii", offset, offset + 4);
      const size = data.readUInt32BE(offset + 4);
      if (/^[a-z]/.test(signature)) return;
      offset += 8 + size;
      if (offset > data.length - hashLength) return;
    }
    return new Map([...entries].map(([slug, values]) => [slug, values.join(":")]));
  } catch {
    return;
  }
}

function divergenceEnvironment(
  root: string,
  effectiveConfig: string | undefined,
): { key: string; index: Map<string, string> } | undefined {
  if (effectiveConfig === undefined) return;
  if (
    [
      "GIT_INDEX_FILE",
      "GIT_CONFIG_GLOBAL",
      "GIT_CONFIG_SYSTEM",
      "XDG_CONFIG_HOME",
      "GIT_EXTERNAL_DIFF",
      "GIT_DIFF_OPTS",
      "GIT_ATTR_NOSYSTEM",
      "GIT_CONFIG_NOSYSTEM",
    ].some((name) => process.env[name])
  )
    return;
  const head = headIdentity(root);
  if (!head) return;
  try {
    const dotGit = join(root, ".git");
    const stat = lstatSync(dotGit);
    const link = stat.isDirectory() ? undefined : readFileSync(dotGit, "utf8").trim();
    if (link !== undefined && !link.startsWith("gitdir: ")) return;
    const gitdir = link === undefined ? dotGit : resolve(root, link.slice(8));
    const commonFile = join(gitdir, "commondir");
    const common = lstatSync(commonFile, { throwIfNoEntry: false })
      ? resolve(gitdir, readFileSync(commonFile, "utf8").trim())
      : gitdir;
    const index = scopedIndex(join(gitdir, "index"), head.length / 2);
    if (!index) return;
    const configs = [
      join(common, "config"),
      join(gitdir, "config.worktree"),
      join(homedir(), ".gitconfig"),
      join(homedir(), ".config/git/config"),
      "/etc/gitconfig",
    ];
    for (const file of configs) {
      const entry = lstatSync(file, { throwIfNoEntry: false });
      if (entry?.isSymbolicLink()) return;
      if (
        entry &&
        /attributesfile|\[(?:include|filter|diff)(?:\s|\])/i.test(readFileSync(file, "utf8"))
      )
        return;
    }
    const paths: string[] = [];
    function visit(path: string) {
      const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      if (entry?.isSymbolicLink()) throw new Error("Cannot cache symlinked Git inputs");
      paths.push(
        `${path}:${entry ? `${entry.ino}:${entry.mtimeNs}:${entry.ctimeNs}:${entry.size}:${entry.mode}` : "missing"}`,
      );
    }
    for (const path of [
      ...configs.filter((path) => path !== join(common, "config")),
      join(common, "info/attributes"),
      join(root, ".gitattributes"),
      join(root, ".scratch/.gitattributes"),
      join(homedir(), ".config/git/attributes"),
      "/etc/gitattributes",
    ])
      visit(path);
    return { key: JSON.stringify([effectiveConfig, paths]), index };
  } catch {
    return;
  }
}

function divergenceIdentity(
  root: string,
  slug: string,
  base: string,
  environment: ReturnType<typeof divergenceEnvironment>,
) {
  if (environment === undefined) return undefined;
  try {
    const paths: string[] = [];
    function visit(path: string) {
      const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      paths.push(
        `${path}:${entry ? `${entry.ino}:${entry.mtimeNs}:${entry.ctimeNs}:${entry.size}:${entry.mode}` : "missing"}`,
      );
      if (entry?.isDirectory() && !entry.isSymbolicLink())
        for (const name of readdirSync(path).sort()) visit(join(path, name));
    }
    visit(join(root, ".scratch", slug));
    return JSON.stringify([base, environment.key, environment.index.get(slug) ?? "", paths]);
  } catch {
    return undefined;
  }
}

function worktreeExists(path: string) {
  try {
    return (
      lstatSync(path, { throwIfNoEntry: false })?.isDirectory() &&
      !lstatSync(dirname(path), { throwIfNoEntry: false })?.isSymbolicLink()
    );
  } catch {
    return false;
  }
}

function gitMetadataVersion(discovery: ReturnType<typeof listWorkItemWorktrees>) {
  const roots = [discovery.registryPath, ...discovery.gitPaths];
  const paths = [
    ...roots,
    join(homedir(), ".gitconfig"),
    join(homedir(), ".config/git/config"),
    "/etc/gitconfig",
  ];
  for (const root of roots) {
    if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const name of readdirSync(root).sort()) {
      if (root === discovery.registryPath)
        paths.push(...["HEAD", "gitdir", "commondir"].map((file) => join(root, name, file)));
      else paths.push(join(root, name));
    }
  }
  return paths
    .map((path) => {
      const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      return `${path}:${stat ? `${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}:${stat.mode}` : "missing"}`;
    })
    .join("\n");
}

/**
 * The server owns Git discovery; core consumes the composed read-only port.
 * Git metadata is statted, never file-watched. Known project-file changes reuse
 * divergence results; unhinted brief/lifecycle reads recheck main divergence.
 */
export function createProjectFiles(
  root: string,
  main: RepoFiles = createNodeRepoFiles(root, true),
) {
  const overlayCaches = new Map<string, ReturnType<typeof createNodeRepoFiles>>();
  const overlayHeads = new Map<string, string>();
  function invalidate(paths?: readonly string[]) {
    if ("invalidate" in main && typeof main.invalidate === "function") main.invalidate(paths);
    for (const files of overlayCaches.values()) files.invalidate(paths);
  }
  let discovery: ReturnType<typeof listWorkItemWorktrees> | undefined;
  let discoveryWarnings: Warning[] = [];
  let metadataVersion: string | undefined;
  const bases = new Map<string, string>();
  const divergence = new Map<string, Warning | null>();
  const divergenceKeys = new Map<string, string>();
  const divergenceEnvironments = new Map<string, string>();
  const baseVersions = new Map<string, string>();
  let effectiveConfig: string | undefined;
  function metadataChanged() {
    if (!discovery) return false;
    try {
      if (
        [
          "GIT_CONFIG",
          "GIT_CONFIG_GLOBAL",
          "GIT_CONFIG_SYSTEM",
          "GIT_CONFIG_COUNT",
          "GIT_CONFIG_PARAMETERS",
          "XDG_CONFIG_HOME",
        ].some((name) => process.env[name])
      )
        return true;
      for (const file of [
        join(dirname(discovery.registryPath), "config"),
        join(homedir(), ".gitconfig"),
        join(homedir(), ".config/git/config"),
        "/etc/gitconfig",
      ]) {
        const entry = lstatSync(file, { throwIfNoEntry: false });
        if (entry?.isSymbolicLink()) return true;
        if (entry && /\[include/i.test(readFileSync(file, "utf8"))) return true;
      }
      return (
        [...discovery.worktrees.values()].some(({ path }) => !worktreeExists(path)) ||
        gitMetadataVersion(discovery) !== metadataVersion
      );
    } catch {
      return true;
    }
  }
  async function seed(slug: string) {
    const initial = discovery ? gitMetadataVersion(discovery) : undefined;
    const next = await listWorkItemWorktreesAsync(root);
    const before = gitMetadataVersion(next);
    if (initial !== undefined && initial !== before) return;
    let output: string | undefined;
    try {
      output = (
        await promisify(execFile)("git", ["config", "--null", "--list"], {
          cwd: root,
          encoding: "utf8",
        })
      ).stdout;
    } catch {
      return;
    }
    if (gitMetadataVersion(next) !== before) return;
    applyDiscovery(next, output, before);
    const worktree = next.worktrees.get(slug);
    const environment = divergenceEnvironment(root, effectiveConfig);
    if (!worktree || !environment) return;
    const base = await workItemBaseCommitAsync(root, slug);
    const key = divergenceIdentity(root, slug, base, environment);
    if (!key) return;
    const differs = await workItemFilesDivergedAsync(root, slug, base);
    const after = divergenceEnvironment(root, effectiveConfig);
    if (gitMetadataVersion(next) !== before || divergenceIdentity(root, slug, base, after) !== key)
      return;
    bases.set(slug, base);
    divergence.set(
      slug,
      differs
        ? {
            path: `.scratch/${slug}/`,
            message: `The main checkout's work item files differ from the worktree's base commit. Edit ${join(worktree.path, ".scratch", slug)} instead.`,
          }
        : null,
    );
    divergenceKeys.set(slug, key);
    divergenceEnvironments.set(
      slug,
      JSON.stringify([environment.key, environment.index.get(slug) ?? ""]),
    );
  }
  function applyDiscovery(
    next: ReturnType<typeof listWorkItemWorktrees>,
    output: string | undefined,
    version: string,
  ) {
    const previous = discovery;
    discovery = next;
    let config: Map<string, string> | undefined;
    try {
      if (output === undefined) throw new Error("Git config unavailable");
      const entries = output
        .split("\0")
        .filter(Boolean)
        .map((entry): [string, string] => {
          const at = entry.indexOf("\n");
          return [at < 0 ? entry : entry.slice(0, at), at < 0 ? "" : entry.slice(at + 1)];
        });
      config = new Map(entries);
      effectiveConfig = createHash("sha256")
        .update(
          JSON.stringify(
            entries.filter(([key]) => !/^branch\.stintwork\/.+\.stintwork-base$/i.test(key)),
          ),
        )
        .digest("hex");
    } catch {
      effectiveConfig = undefined;
      /* Fall back to full invalidation when effective config is unavailable. */
    }
    for (const [slug, worktree] of discovery.worktrees) {
      const configured = config?.get(`branch.stintwork/${slug}.stintwork-base`);
      const reflog = join(dirname(discovery.registryPath), "logs/refs/heads/stintwork", slug);
      const entry = lstatSync(reflog, { bigint: true, throwIfNoEntry: false });
      const version = config
        ? JSON.stringify([
            worktree.path,
            configured ?? null,
            configured === undefined && entry
              ? `${entry.ino}:${entry.mtimeNs}:${entry.ctimeNs}:${entry.size}`
              : null,
          ])
        : undefined;
      if (
        !version ||
        previous?.worktrees.get(slug)?.path !== worktree.path ||
        baseVersions.get(slug) !== version
      ) {
        bases.delete(slug);
        divergence.delete(slug);
        divergenceKeys.delete(slug);
        divergenceEnvironments.delete(slug);
      }
      if (version) baseVersions.set(slug, version);
      else baseVersions.delete(slug);
    }
    for (const slug of bases.keys())
      if (!discovery.worktrees.has(slug)) {
        bases.delete(slug);
        divergence.delete(slug);
        divergenceKeys.delete(slug);
        divergenceEnvironments.delete(slug);
        baseVersions.delete(slug);
      }
    metadataVersion = version;
    discoveryWarnings = [];
  }
  const read = (changedPaths?: readonly string[]) => {
    invalidate(changedPaths);
    if (!discovery || discoveryWarnings.length > 0 || metadataChanged()) {
      try {
        const before = discovery ? gitMetadataVersion(discovery) : undefined;
        const next = listWorkItemWorktrees(root);
        let output: string | undefined;
        try {
          output = execFileSync("git", ["config", "--null", "--list"], {
            cwd: root,
            encoding: "utf8",
          });
        } catch {
          /* Unavailable config invalidates divergence caches. */
        }
        applyDiscovery(next, output, before ?? gitMetadataVersion(next));
      } catch (error) {
        bases.clear();
        divergence.clear();
        divergenceKeys.clear();
        divergenceEnvironments.clear();
        baseVersions.clear();
        if (discovery) discovery = { ...discovery, worktrees: new Map() };
        discoveryWarnings = [
          { path: ".git", message: `Cannot discover worktrees: ${String(error)}` },
        ];
      }
    }
    const warnings = [...discoveryWarnings];
    const overlays = new Map<string, RepoFiles>();
    const worktreePaths = new Map<string, string>();
    const watchPaths = projectPaths.map((path) => join(root, path));
    const environment = divergenceEnvironment(root, effectiveConfig);
    if (discovery) {
      for (const [slug, worktree] of discovery.worktrees) {
        let port = overlayCaches.get(worktree.path);
        if (!port) {
          port = createNodeRepoFiles(worktree.path, true);
          overlayCaches.set(worktree.path, port);
        }
        const head = headIdentity(worktree.path);
        if (!head || overlayHeads.get(worktree.path) !== head) port.invalidate();
        if (head) overlayHeads.set(worktree.path, head);
        else overlayHeads.delete(worktree.path);
        overlays.set(slug, port);
        worktreePaths.set(slug, worktree.path);
        watchPaths.push(join(worktree.path, ".scratch", slug));
        if (slug.startsWith("github-"))
          watchPaths.push(join(worktree.path, ".stintwork", "github"));
        const mainScope = join(root, ".scratch", slug);
        if (
          changedPaths &&
          environment &&
          divergenceEnvironments.get(slug) ===
            JSON.stringify([environment.key, environment.index.get(slug) ?? ""]) &&
          divergence.has(slug) &&
          !changedPaths.some((path) => within(path, mainScope) || within(mainScope, path))
        ) {
          const warning = divergence.get(slug);
          if (warning) warnings.push(warning);
          continue;
        }
        try {
          const base = bases.get(slug) ?? workItemBaseCommit(root, slug);
          bases.set(slug, base);
          const key = divergenceIdentity(root, slug, base, environment);
          if (key && divergenceKeys.get(slug) === key && divergence.has(slug)) {
            const warning = divergence.get(slug);
            if (warning) warnings.push(warning);
            continue;
          }
          divergence.set(
            slug,
            workItemFilesDiverged(root, slug, base)
              ? {
                  path: `.scratch/${slug}/`,
                  message: `The main checkout's work item files differ from the worktree's base commit. Edit ${join(worktree.path, ".scratch", slug)} instead.`,
                }
              : null,
          );
          const settledEnvironment = key ? divergenceEnvironment(root, effectiveConfig) : undefined;
          const settledKey = divergenceIdentity(root, slug, base, settledEnvironment);
          if (settledKey) {
            divergenceKeys.set(slug, settledKey);
            if (settledEnvironment)
              divergenceEnvironments.set(
                slug,
                JSON.stringify([settledEnvironment.key, settledEnvironment.index.get(slug) ?? ""]),
              );
            else divergenceEnvironments.delete(slug);
          } else {
            divergenceKeys.delete(slug);
            divergenceEnvironments.delete(slug);
          }
        } catch (error) {
          divergenceKeys.delete(slug);
          divergenceEnvironments.delete(slug);
          divergence.set(slug, {
            path: `.scratch/${slug}/`,
            message: `Cannot check divergence: ${String(error)}`,
          });
        }
        const warning = divergence.get(slug);
        if (warning) warnings.push(warning);
      }
    }
    for (const path of overlayCaches.keys())
      if (![...worktreePaths.values()].includes(path)) {
        overlayCaches.delete(path);
        overlayHeads.delete(path);
      }
    return {
      ...(root ? { root } : {}),
      files: composeWorkItemFiles(main, overlays),
      worktreePaths,
      watchPaths,
      warnings,
    };
  };
  return Object.assign(read, { metadataChanged, invalidate, seed });
}

export type ProjectFilesReader = ((
  changedPaths?: readonly string[],
) => ReturnType<ReturnType<typeof createProjectFiles>>) & {
  metadataChanged(): boolean;
  seed?(slug: string): Promise<void>;
};
