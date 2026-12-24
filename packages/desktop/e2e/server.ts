// SPDX-License-Identifier: Apache-2.0
import { createAgentRegistry } from "../../agents/src/index.js";
import { createFakeAgentLauncher, fakeAgentProfiles } from "../../agents/src/testing.js";
import { join } from "node:path";
import { appendFileSync } from "node:fs";
import { createProjectServer } from "../../server/src/index.js";
import { listenOnAvailablePort } from "../../cli/src/port.js";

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
appendFileSync(process.env.STINTWORK_E2E_PIDS ?? "/dev/null", `${process.pid}\n`);
const project = createProjectServer(
  process.argv[2],
  join(process.env.STINTWORK_E2E_RUNTIME ?? "", "web"),
  {
    ...(process.env.STINTWORK_E2E_REAL_AGENTS
      ? {}
      : { agentRegistry: createAgentRegistry([{ ...fakeAgentProfiles.codex, launch }]) }),
  },
);
const starting = project.start();
const close = () => starting.then(() => project.stop());
process.once("disconnect", () => {
  void close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
});
const server = await starting;
const port = await listenOnAvailablePort(server, Number(process.env.STINTWORK_E2E_PORT));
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
      void close().then(
        () => process.exit(0),
        (error) => {
          console.error(error);
          process.exit(1);
        },
      ),
  );
}
console.log(JSON.stringify({ url: `http://127.0.0.1:${port}` }));
