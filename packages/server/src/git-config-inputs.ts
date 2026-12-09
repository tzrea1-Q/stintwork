// SPDX-License-Identifier: Apache-2.0
import { lstatSync, statSync, type BigIntStats } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { homedir } from "node:os";

function home() {
  return process.env.HOME || homedir();
}

function pathValue(value: string, base: string) {
  if (value.startsWith("~") && value !== "~" && !value.startsWith("~/"))
    throw new Error("Cannot resolve another user’s Git config path");
  const expanded =
    value === "~" ? home() : value.startsWith("~/") ? join(home(), value.slice(2)) : value;
  return isAbsolute(expanded) ? expanded : resolve(base, expanded);
}

export function configInputs(output: string, cwd: string, head: string) {
  const fields = output.split("\0");
  if (fields.pop() !== "" || fields.length % 2) throw new Error("Invalid Git config output");
  const entries: [string, string][] = [];
  const paths = new Set<string>();
  const env = process.env;
  const xdg = env.XDG_CONFIG_HOME || join(home(), ".config");
  if (!env.GIT_CONFIG_NOSYSTEM || /^(0|false|no|off)$/i.test(env.GIT_CONFIG_NOSYSTEM))
    paths.add(pathValue(env.GIT_CONFIG_SYSTEM || "/etc/gitconfig", cwd));
  if (env.GIT_CONFIG_GLOBAL) paths.add(pathValue(env.GIT_CONFIG_GLOBAL, cwd));
  else {
    paths.add(join(home(), ".gitconfig"));
    paths.add(join(xdg, "git/config"));
  }
  for (let i = 0; i < fields.length; i += 2) {
    const origin = fields[i];
    const entry = fields[i + 1];
    const at = entry.indexOf("\n");
    const key = at < 0 ? entry : entry.slice(0, at);
    const value = at < 0 ? "" : entry.slice(at + 1);
    entries.push([key, value]);
    const file = origin.startsWith("file:") ? pathValue(origin.slice(5), cwd) : undefined;
    if (file) paths.add(file);
    if (/^include(?:if\..+)?\.path$/i.test(key) && value) {
      paths.add(pathValue(value, file ? dirname(file) : cwd));
      if (/^includeif\.onbranch:/i.test(key)) paths.add(head);
    }
  }
  return { entries, paths: [...paths].sort() };
}

export function inputIdentity(paths: readonly string[]) {
  return JSON.stringify(
    paths.map((path) => {
      const describe = (entry: BigIntStats | undefined) =>
        entry
          ? `${entry.dev}:${entry.ino}:${entry.mtimeNs}:${entry.ctimeNs}:${entry.size}:${entry.mode}`
          : "missing";
      const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      const target = entry?.isSymbolicLink()
        ? statSync(path, { bigint: true, throwIfNoEntry: false })
        : undefined;
      return [path, describe(entry), entry?.isSymbolicLink() ? describe(target) : null];
    }),
  );
}

export function configEnvironment() {
  return JSON.stringify(
    Object.entries(process.env)
      .filter(
        ([key]) =>
          key === "HOME" ||
          key === "XDG_CONFIG_HOME" ||
          key.startsWith("GIT_CONFIG") ||
          key === "GIT_ATTR_NOSYSTEM",
      )
      .sort(),
  );
}

export function attributesPath(value: string | undefined, cwd: string) {
  return value
    ? pathValue(value, cwd)
    : join(process.env.XDG_CONFIG_HOME || join(home(), ".config"), "git/attributes");
}
