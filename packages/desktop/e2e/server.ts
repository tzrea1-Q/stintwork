// SPDX-License-Identifier: Apache-2.0

import { join } from "node:path";
import { createAgentRegistry } from "../../agents/src/index.js";
import { createFakeAgentLauncher, fakeAgentProfiles } from "../../agents/src/testing.js";
import { startProject } from "../../cli/src/start-project.js";

const launch = createFakeAgentLauncher([
  { type: "message", text: "Before opening B" },
  { type: "delay", milliseconds: 8000 },
  { type: "message", text: "After opening B" },
  { type: "delay", milliseconds: 8000 },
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
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void project.close());
}
console.log(JSON.stringify({ url: project.url }));
