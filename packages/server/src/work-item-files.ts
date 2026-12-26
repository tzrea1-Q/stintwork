// SPDX-License-Identifier: Apache-2.0
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve, sep } from "node:path";
import { composeWorkItemFiles, type RepoFiles, type Warning } from "@stintwork/core";
import {
  listWorkItemWorktrees,
  listWorkItemWorktreesAsync,
  worktreeExists,
  workItemBaseCommit,
  workItemBaseCommitAsync,
  workItemFilesDiverged,
  workItemFilesDivergedAsync,
} from "@stintwork/git";
import { createNodeRepoFiles, projectPaths } from "./repo-files.js";
import { headIdentity } from "./git-identity.js";
import { createMissingWorktreeBranches } from "./missing-worktree-branches.js";
import {
  attributesPath,
  configEnvironment,
  configInputs,
  inputIdentity,
} from "./git-config-inputs.js";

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
  configPaths: readonly string[],
  attributes: string | undefined,
): { key: string; index: Map<string, string> } | undefined {
  if (effectiveConfig === undefined) return;
  if (["GIT_INDEX_FILE", "GIT_EXTERNAL_DIFF", "GIT_DIFF_OPTS"].some((name) => process.env[name]))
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
    const paths = inputIdentity([
      ...configPaths.filter((path) => path !== join(common, "config")),
      join(common, "info/attributes"),
      join(root, ".gitattributes"),
      join(root, ".scratch/.gitattributes"),
      attributesPath(attributes, root),
      ...(process.env.GIT_ATTR_NOSYSTEM ? [] : ["/etc/gitattributes"]),
    ]);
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

function gitMetadataVersion(discovery: ReturnType<typeof listWorkItemWorktrees>) {
  const roots = [discovery.registryPath, ...discovery.gitPaths];
  const paths = [...roots];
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
  const missingBranches = createMissingWorktreeBranches(root);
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
  let configPaths: string[] = [];
  let configVersion: string | undefined;
  let configEnv: string | undefined;
  let attributes: string | undefined;
  const getEnvironment = () =>
    divergenceEnvironment(
      root,
      configVersion === undefined ? undefined : effectiveConfig,
      configPaths,
      attributes,
    );
  function metadataChanged() {
    if (!discovery) return false;
    try {
      if (
        [...discovery.worktrees.values()].some(({ path }) => !worktreeExists(path)) ||
        gitMetadataVersion(discovery) !== metadataVersion ||
        (configEnv !== undefined && configEnv !== configEnvironment())
      )
        return true;
      if (configVersion === undefined) return "unknown" as const;
      return inputIdentity(configPaths) !== configVersion;
    } catch {
      return "unknown" as const;
    }
  }
  type ConfigSnapshot = {
    parsed: ReturnType<typeof configInputs>;
    version: string;
    env: string;
  };
  function* configRead(head: string): Generator<void, ConfigSnapshot | undefined, string> {
    const knownPaths = configPaths;
    const before = inputIdentity(knownPaths);
    const env = configEnvironment();
    const output = yield;
    const parsed = configInputs(output, root, head);
    if (env !== configEnvironment()) return;
    if (JSON.stringify(parsed.paths) === JSON.stringify(knownPaths))
      return { parsed, version: before, env };
    const version = inputIdentity(parsed.paths);
    const confirmed = yield;
    if (
      confirmed !== output ||
      env !== configEnvironment() ||
      inputIdentity(parsed.paths) !== version
    )
      return;
    return { parsed, version, env };
  }
  const configArgs = ["config", "--null", "--list", "--show-origin"];
  function readConfig(head: string): ConfigSnapshot | undefined {
    try {
      const steps = configRead(head);
      let step = steps.next();
      while (!step.done)
        step = steps.next(execFileSync("git", configArgs, { cwd: root, encoding: "utf8" }));
      return step.value;
    } catch {
      return;
    }
  }
  async function readConfigAsync(head: string): Promise<ConfigSnapshot | undefined> {
    try {
      const steps = configRead(head);
      let step = steps.next();
      while (!step.done)
        step = steps.next(
          (await promisify(execFile)("git", configArgs, { cwd: root, encoding: "utf8" })).stdout,
        );
      return step.value;
    } catch {
      return;
    }
  }
  async function seed(slug: string) {
    const initial = discovery ? gitMetadataVersion(discovery) : undefined;
    const next = await listWorkItemWorktreesAsync(root);
    const before = gitMetadataVersion(next);
    if (initial !== undefined && initial !== before) return;
    const config = await readConfigAsync(join(dirname(next.registryPath), "HEAD"));
    if (!config || gitMetadataVersion(next) !== before) return;
    applyDiscovery(next, config, before);
    const worktree = next.worktrees.get(slug);
    if (!worktree) {
      await missingBranches.seed(slug);
      return;
    }
    const environment = getEnvironment();
    if (!environment) return;
    const base = await workItemBaseCommitAsync(root, slug);
    const key = divergenceIdentity(root, slug, base, environment);
    if (!key) return;
    const differs = await workItemFilesDivergedAsync(root, slug, base);
    const after = getEnvironment();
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
    snapshot: ConfigSnapshot | undefined,
    version: string,
  ) {
    const previous = discovery;
    discovery = next;
    let config: Map<string, string> | undefined;
    if (snapshot) {
      const { entries, paths } = snapshot.parsed;
      configPaths = paths;
      configVersion = snapshot.version;
      configEnv = snapshot.env;
      config = new Map(entries);
      attributes = config.get("core.attributesfile");
      effectiveConfig = createHash("sha256")
        .update(
          JSON.stringify(
            entries.filter(([key]) => !/^branch\.stintwork\/.+\.stintwork-base$/i.test(key)),
          ),
        )
        .digest("hex");
    } else {
      effectiveConfig = undefined;
      configVersion = undefined;
      configEnv = undefined;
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
        const config = readConfig(join(dirname(next.registryPath), "HEAD"));
        applyDiscovery(next, config, before ?? gitMetadataVersion(next));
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
    const environment = getEnvironment();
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
          const settledEnvironment = key ? getEnvironment() : undefined;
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
  return Object.assign(read, {
    metadataChanged,
    invalidate,
    seed,
    missingBranch: missingBranches.read,
    missingWorktree(slug: string) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)) return;
      const path = join(dirname(root), `${basename(root)}-worktrees`, slug);
      if (worktreeExists(path)) return;
      const comparison = missingBranches.read(slug);
      if (comparison && comparison.ownCommits > 0) return comparison;
    },
  });
}

export type ProjectFilesReader = ((
  changedPaths?: readonly string[],
) => ReturnType<ReturnType<typeof createProjectFiles>>) & {
  metadataChanged(): boolean | "unknown";
  seed?(slug: string): Promise<void>;
  missingWorktree?(slug: string): { ownCommits: number; behind: number } | undefined;
  missingBranch?(slug: string): { ownCommits: number; behind: number } | undefined;
};
