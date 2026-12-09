// SPDX-License-Identifier: Apache-2.0
import { lstatSync, readFileSync, readdirSync, type Stats } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const directories = [".scratch", ".stintwork", "docs/agents", "docs/adr"];
const rootFiles = ["AGENTS.md", "CLAUDE.md", "GLOSSARY.md", ".gitignore"];
export const projectPaths = [...directories, ...rootFiles];

export function createNodeRepoFiles(repoRoot: string, cached = false) {
  const root = resolve(repoRoot);
  const stats = new Map<string, Stats | undefined>();
  const directoriesCache = new Map<string, string[]>();
  const contents = new Map<string, string | undefined>();
  const lists = new Map<string, string[]>();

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
