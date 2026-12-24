// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";

// ps includes the original environment with -E on macOS. The run UUID and isolated HOME
// identify even descendants that have been reparented after their server exited.
export function findProcesses(pids, directory, marker, output, self = process.pid) {
  const token = (text, value) => ` ${text} `.includes(` ${value} `);
  return output
    .split("\n")
    .map((line) => {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
      return match && { pid: Number(match[1]), ppid: Number(match[2]), command: match[3] };
    })
    .filter(
      (row) =>
        row &&
        row.pid !== self &&
        token(row.command, `STINTWORK_E2E_RUN=${marker}`) &&
        token(row.command, `HOME=${directory}`) &&
        (!pids.has(row.pid) ||
          row.command.split(/\s(?:HOME|STINTWORK_E2E_RUN)=/)[0].includes(directory)),
    );
}

export function searchProcesses(pids, directory, marker) {
  const env = { ...process.env };
  delete env.STINTWORK_E2E_RUN;
  return findProcesses(
    pids,
    directory,
    marker,
    execFileSync("ps", ["-axEww", "-o", "pid=,ppid=,command="], { encoding: "utf8", env }),
  );
}

export async function cleanupProcesses(pids, directory, marker) {
  let alive = searchProcesses(pids, directory, marker);
  const end = Date.now() + 5000;
  while (alive.length && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    alive = searchProcesses(pids, directory, marker);
  }
  const remaining = alive.map(({ pid, ppid }) => ({ pid, ppid }));
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    for (const row of searchProcesses(pids, directory, marker).reverse()) {
      try {
        process.kill(row.pid, signal);
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return remaining;
}
