// SPDX-License-Identifier: Apache-2.0
import { basename, dirname, join } from "node:path";

export function helperExecutable(execPath: string, exists: (path: string) => boolean): string {
  const macos = dirname(execPath);
  if (basename(macos) !== "MacOS" || basename(dirname(macos)) !== "Contents") return execPath;
  const name = `${basename(execPath)} Helper`;
  const helper = join(dirname(macos), "Frameworks", `${name}.app`, "Contents", "MacOS", name);
  return exists(helper) ? helper : execPath;
}
