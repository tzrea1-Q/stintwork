// SPDX-License-Identifier: Apache-2.0
import { createAgentRegistry } from "../../agents/src/index.js";
import { createFakeAgentLauncher, fakeAgentProfiles } from "../../agents/src/testing.js";
import { join } from "node:path";
import { appendFileSync } from "node:fs";
import { startProject } from "../../cli/src/start-project.js";

const launch = createFakeAgentLauncher([
  { type: "write", path: "desktop-recovery.txt", content: "unfinished work" },
  { type: "message", text: "Before opening B" },
  { type: "delay", milliseconds: 8000 },
  { type: "message", text: "After opening B" },
  { type: "delay", milliseconds: 8000 },
  { type: "message", text: "After reopening A" },
  { type: "delay", milliseconds: 8000 },
  { type: "message", text: "After Dock activation" },
  { type: "hang" },
]);
const project = await startProject(
  process.argv[2],
  join(process.env.STINTWORK_E2E_RUNTIME ?? "", "web"),
  {
    ...(process.env.STINTWORK_E2E_REAL_AGENTS
      ? {}
      : { agentRegistry: createAgentRegistry([{ ...fakeAgentProfiles.codex, launch }]) }),
  },
);
process.on("exit", (code) =>
  appendFileSync(
    process.env.STINTWORK_E2E_EXITS ?? "/dev/null",
    `${JSON.stringify({ root: process.argv[2], pid: process.pid, code })}\n`,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(
    signal,
    () =>
      void project.close().then(
        () => process.exit(0),
        (error) => {
          console.error(error);
          process.exit(1);
        },
      ),
  );
}
console.log(JSON.stringify({ url: project.url }));
