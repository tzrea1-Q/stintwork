// SPDX-License-Identifier: Apache-2.0
import { spawn, type ChildProcess } from "node:child_process";
import { basename, join } from "node:path";
import { app, BrowserWindow, dialog, shell } from "electron";
import { findGitRoot } from "../../cli/src/project.js";
import { chooseProject } from "./choose-project.js";

let child: ChildProcess | undefined;
let window: BrowserWindow | undefined;

async function openProject() {
  const root = await chooseProject(
    async () => {
      const result = await dialog.showOpenDialog({ properties: ["openDirectory"] });
      return result.canceled ? undefined : result.filePaths[0];
    },
    findGitRoot,
    async () => {
      await dialog.showMessageBox({
        type: "warning",
        message: "Choose a folder inside a Git project.",
      });
    },
  );
  if (!root) {
    app.quit();
    return;
  }
  child = spawn(process.execPath, [join(process.resourcesPath, "runtime/server.mjs"), root], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const server = child;
  const url = await new Promise<string>((resolve, reject) => {
    let output = "";
    server.stdout?.on("data", (data: Buffer) => {
      output += data.toString();
      const line = output.split("\n")[0];
      if (output.includes("\n")) {
        try {
          resolve(JSON.parse(line).url);
        } catch (error) {
          reject(error);
        }
      }
    });
    server.stderr?.on("data", (data: Buffer) => {
      console.error(data.toString());
    });
    server.once("error", reject);
    server.once("exit", (code) => reject(new Error(`Project server exited: ${code}`)));
  });
  window = new BrowserWindow({
    title: `${basename(root)} — Stintwork`,
    backgroundColor: "#f2f2f3",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.webContents.on("page-title-updated", (event) => event.preventDefault());
  const blockExternal = (event: Electron.Event, target: string) => {
    if (new URL(target).origin !== url) {
      event.preventDefault();
      if (["http:", "https:"].includes(new URL(target).protocol)) void shell.openExternal(target);
    }
  };
  window.webContents.on("will-navigate", blockExternal);
  window.webContents.on("will-redirect", blockExternal);
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (new URL(target).origin !== url && ["http:", "https:"].includes(new URL(target).protocol))
      void shell.openExternal(target);
    return { action: "deny" };
  });
  await window.loadURL(url);
}
app
  .whenReady()
  .then(openProject)
  .catch((error: unknown) => {
    dialog.showErrorBox("Stintwork", String(error));
    app.quit();
  });
app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  child?.kill("SIGTERM");
});
