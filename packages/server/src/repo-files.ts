// SPDX-License-Identifier: Apache-2.0
import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  type Stats,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { deserialize, serialize } from "node:v8";
import {
  applyStintLogEntry,
  isStintLogEntry,
  type Stint,
  type StintLogEntry,
  type Warning,
} from "@stintwork/core";

const directories = [".scratch", ".stintwork", "docs/agents", "docs/adr"];
const rootFiles = ["AGENTS.md", "CLAUDE.md", "GLOSSARY.md", ".gitignore"];
export const projectPaths = [...directories, ...rootFiles];

export function createNodeRepoFiles(repoRoot: string, cached = false) {
  const root = resolve(repoRoot);
  const stats = new Map<string, Stats | undefined>();
  const directoriesCache = new Map<string, string[]>();
  const contents = new Map<string, string | undefined>();
  const lists = new Map<string, string[]>();
  const stintLogs = new Map<
    string,
    {
      size: number;
      mtimeMs: number;
      ino: number;
      dev: number;
      complete: boolean;
      stint: Stint | null;
      warnings: Warning[];
      copy: Buffer;
    }
  >();

  function invalidate(paths?: readonly string[]) {
    if (!paths) {
      stats.clear();
      directoriesCache.clear();
      contents.clear();
      lists.clear();
      return;
    }
    for (const changed of paths) {
      const path = relative(root, resolve(changed));
      if (path === ".." || path.startsWith(`..${sep}`)) {
        if (root.startsWith(`${resolve(changed)}${sep}`)) invalidate();
        continue;
      }
      const scope = path.split(sep).join("/");
      for (const map of [stats, directoriesCache, contents])
        for (const key of map.keys()) {
          const candidate = key.replace(/\/$/, "");
          if (
            !scope ||
            !candidate ||
            candidate === scope ||
            candidate.startsWith(`${scope}/`) ||
            scope.startsWith(`${candidate}/`)
          )
            map.delete(key);
        }
      for (const key of lists.keys())
        if (!scope || !key || scope.startsWith(key) || key.startsWith(scope)) lists.delete(key);
    }
  }

  function entry(path: string) {
    const parts = path.split("/");
    if (
      path.includes("\\") ||
      path.includes("\0") ||
      parts.some((part) => !part || part === "." || part === "..") ||
      !(
        rootFiles.includes(path) ||
        directories.some((directory) => path === directory || path.startsWith(`${directory}/`))
      )
    ) {
      return undefined;
    }
    let absolute = root;
    for (const [index, part] of parts.entries()) {
      absolute = join(absolute, part);
      const key = parts.slice(0, index + 1).join("/");
      let stat = stats.get(key);
      if (!cached || !stats.has(key)) {
        stat = lstatSync(absolute, { throwIfNoEntry: false });
        if (cached) stats.set(key, stat);
      }
      if (!stat || stat.isSymbolicLink() || (index < parts.length - 1 && !stat.isDirectory())) {
        return undefined;
      }
      if (index === parts.length - 1) return stat;
    }
    return undefined;
  }

  return {
    readStintLog(path: string) {
      if (!/^\.stintwork\/local\/stints\/[^/\\]+\.jsonl$/.test(path)) return undefined;
      for (const part of [".stintwork", ".stintwork/local", ".stintwork/local/stints"]) {
        const directory = lstatSync(join(root, part), { throwIfNoEntry: false });
        if (!directory?.isDirectory() || directory.isSymbolicLink()) return undefined;
      }
      const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
      if (!stat?.isFile() || stat.isSymbolicLink()) {
        stintLogs.delete(path);
        return undefined;
      }
      const previous = stintLogs.get(path);
      if (
        previous &&
        previous.size === stat.size &&
        previous.mtimeMs === stat.mtimeMs &&
        previous.ino === stat.ino &&
        previous.dev === stat.dev
      )
        return deserialize(previous.copy) as { stint: Stint | null; warnings: Warning[] };
      const append =
        previous?.complete &&
        previous.ino === stat.ino &&
        previous.dev === stat.dev &&
        stat.size > previous.size;
      const offset = append ? previous.size : 0;
      const descriptor = openSync(join(root, path), "r");
      let data: Buffer;
      try {
        const actual = fstatSync(descriptor);
        if (
          actual.ino !== stat.ino ||
          actual.dev !== stat.dev ||
          actual.size !== stat.size ||
          actual.mtimeMs !== stat.mtimeMs
        )
          throw new Error("Stint log changed while reading");
        data = Buffer.alloc(stat.size - offset);
        let read = 0;
        while (read < data.length) {
          const bytes = readSync(descriptor, data, read, data.length - read, offset + read);
          if (!bytes) throw new Error("Stint log changed while reading");
          read += bytes;
        }
        const after = fstatSync(descriptor);
        if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs)
          throw new Error("Stint log changed while reading");
      } finally {
        closeSync(descriptor);
      }
      let stint = append ? previous.stint : null;
      const warnings = append ? previous.warnings.slice() : [];
      const entries: StintLogEntry[] = [];
      for (const line of data.toString("utf8").split("\n").filter(Boolean)) {
        try {
          const value: unknown = JSON.parse(line);
          if (!isStintLogEntry(value)) throw new Error("Invalid stint log entry");
          entries.push(value);
        } catch {
          warnings.push({ path, message: "Invalid stint log entry; skipped" });
        }
      }
      for (const entry of entries) stint = applyStintLogEntry(stint, entry);
      // ponytail: the serialized copy uses extra memory per log; evict old copies if histories grow large.
      const copy = serialize({ stint, warnings });
      stintLogs.set(path, {
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        ino: stat.ino,
        dev: stat.dev,
        complete: stat.size === 0 || data.at(-1) === 10,
        stint,
        warnings,
        copy,
      });
      return deserialize(copy) as { stint: Stint | null; warnings: Warning[] };
    },
    list(prefix: string) {
      const hit = cached ? lists.get(prefix) : undefined;
      if (hit) return hit.slice();
      const paths: string[] = [];
      function visit(path: string) {
        const stat = entry(path);
        if (stat?.isFile()) {
          if (path.startsWith(prefix)) paths.push(path);
        } else if (stat?.isDirectory()) {
          let names = directoriesCache.get(path);
          if (!cached || !names) {
            names = readdirSync(join(root, path)).sort();
            if (cached) directoriesCache.set(path, names);
          }
          for (const name of names) visit(`${path}/${name}`);
        }
      }
      for (const path of projectPaths) {
        if (path.startsWith(prefix) || prefix.startsWith(`${path}/`)) visit(path);
      }
      paths.sort();
      if (prefix === ".stintwork/local/stints/") {
        const present = new Set(paths);
        for (const path of stintLogs.keys()) if (!present.has(path)) stintLogs.delete(path);
      }
      if (cached) lists.set(prefix, paths);
      return paths.slice();
    },
    read(path: string) {
      if (cached && contents.has(path)) return contents.get(path);
      const text = entry(path)?.isFile() ? readFileSync(join(root, path), "utf8") : undefined;
      if (cached) contents.set(path, text);
      return text;
    },
    invalidate,
  };
}
