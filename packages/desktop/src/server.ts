// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from "node:url";
import { startProject } from "../../cli/src/start-project.js";

const root = process.argv[2];
if (!root) throw new Error("Project path is required.");
const project = await startProject(root, fileURLToPath(new URL("./web/", import.meta.url)));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    project.close().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  });
}
console.log(JSON.stringify({ url: project.url }));
