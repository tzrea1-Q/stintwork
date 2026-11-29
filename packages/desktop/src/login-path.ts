// SPDX-License-Identifier: Apache-2.0
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { userInfo } from "node:os";
import { delimiter } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
type Runner = (command: string, args: string[]) => Promise<string>;

export async function loginPath(
  env: NodeJS.ProcessEnv,
  run: Runner = async (command, args) =>
    (await exec(command, args, { env, timeout: 5000, killSignal: "SIGKILL" })).stdout,
  accountShell: () => string | null = () => userInfo().shell,
): Promise<string> {
  const current = env.PATH ?? "";
  let shell = env.SHELL;
  if (!shell) {
    try {
      shell = accountShell() || undefined;
    } catch {
      // The account database may be unavailable.
    }
  }
  const marker = `STINTWORK_PATH_${randomUUID().replaceAll("-", "")}`;
  let discovered = "";
  try {
    const output = await run(shell || "/bin/zsh", [
      "-ilc",
      `printf '${marker}%s${marker}' "$PATH"`,
    ]);
    const start = output.indexOf(marker);
    const end = start < 0 ? -1 : output.indexOf(marker, start + marker.length);
    if (end >= 0) discovered = output.slice(start + marker.length, end).trim();
  } catch {
    // Finder may launch without a usable shell.
  }
  if (!discovered) {
    try {
      discovered = (await run("launchctl", ["getenv", "PATH"])).trim();
    } catch {
      // Keep the inherited PATH if launchctl is unavailable.
    }
  }
  return [...new Set(`${discovered}${delimiter}${current}`.split(delimiter).filter(Boolean))].join(
    delimiter,
  );
}
