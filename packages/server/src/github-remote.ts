// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseGithubOrigin } from "./github-discovery.js";

export function githubRemoteReader(root: string) {
  let cachedKey: string | undefined;
  let cached: boolean | undefined;
  return (): boolean | undefined => {
    try {
      const dotGit = join(root, ".git");
      const gitdir = statSync(dotGit).isDirectory()
        ? dotGit
        : resolve(
            root,
            readFileSync(dotGit, "utf8")
              .trim()
              .replace(/^gitdir: /, ""),
          );
      let common = gitdir;
      try {
        common = resolve(gitdir, readFileSync(join(gitdir, "commondir"), "utf8").trim());
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      const config = join(common, "config");
      const stat = statSync(config);
      const key = `${config}:${stat.mtimeMs}:${stat.size}`;
      if (key === cachedKey) return cached;
      let origin: string;
      try {
        origin = execFileSync(
          "git",
          ["config", "--file", config, "--get-all", "remote.origin.url"],
          { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        ).trim();
      } catch (error) {
        if ((error as { status?: number }).status !== 1) throw error;
        origin = "";
      }
      cached = !!parseGithubOrigin(origin);
      cachedKey = key;
      return cached;
    } catch {
      cachedKey = undefined;
      return undefined;
    }
  };
}
