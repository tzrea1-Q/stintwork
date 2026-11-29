// SPDX-License-Identifier: Apache-2.0
import { createProjectServer } from "@stintwork/server";
import { listenOnAvailablePort } from "./port.js";

export async function startProject(
  root: string,
  webRoot?: string,
  options?: Parameters<typeof createProjectServer>[2],
) {
  const project = createProjectServer(root, webRoot, options);
  try {
    const server = await project.start();
    const port = await listenOnAvailablePort(server);
    return { url: `http://127.0.0.1:${port}`, close: () => project.stop() };
  } catch (error) {
    await project.stop();
    throw error;
  }
}
