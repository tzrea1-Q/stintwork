// SPDX-License-Identifier: Apache-2.0
import { type ChildProcess, spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { app, BrowserWindow, dialog, Menu, shell } from "electron";
import { findGitRoot } from "../../cli/src/project.js";
import { chooseProject } from "./choose-project.js";
import { loginPath } from "./login-path.js";
import { lastProject, rememberProject } from "./preferences.js";

const desktopPath = loginPath(process.env);

const projects = new Map<string, { child: ChildProcess; window: BrowserWindow; url: string }>();
const opening = new Map<string, Promise<void>>();
const children = new Set<ChildProcess>();
const preferences = () => join(app.getPath("userData"), "preferences.json");

async function choose() {
  return chooseProject(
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
}

async function openProject(root: string) {
  const existing = projects.get(root);
  if (existing) {
    existing.window.focus();
    await rememberProject(root, (data) => writeFile(preferences(), data));
    return;
  }
  const pending = opening.get(root);
  if (pending) return pending;
  const task = createProject(root);
  opening.set(root, task);
  try {
    await task;
  } finally {
    opening.delete(root);
  }
}

async function createProject(root: string) {
  const runtime = join(dirname(app.getAppPath()), "runtime");
  const entry =
    !app.isPackaged && process.env.STINTWORK_DESKTOP_SERVER
      ? process.env.STINTWORK_DESKTOP_SERVER
      : join(runtime, "server.mjs");
  const child = spawn(process.execPath, [entry, root], {
    env: { ...process.env, PATH: await desktopPath, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.add(child);
  child.once("exit", () => children.delete(child));
  const server = child;
  let window: BrowserWindow | undefined;
  try {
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
    projects.set(root, { child, window, url });
    // Ticket 04: keep the server and reconnect a closed project window.
    window.once("closed", () => {
      projects.delete(root);
      child.kill("SIGTERM");
    });
    await rememberProject(root, (data) => writeFile(preferences(), data));
  } catch (error) {
    window?.destroy();
    child.kill("SIGTERM");
    throw error;
  }
}
async function selectProject() {
  const root = await choose();
  if (root) await openProject(root);
  else if (projects.size === 0) app.quit();
}

function report(error: unknown) {
  dialog.showErrorBox("Stintwork", String(error));
}

app
  .whenReady()
  .then(async () => {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        {
          label: "File",
          submenu: [
            {
              id: "open-project",
              label: "Open Project…",
              accelerator: "CmdOrCtrl+O",
              click: () => {
                void selectProject().catch(report);
              },
            },
          ],
        },
        { role: "editMenu" },
        { role: "viewMenu" },
        { role: "windowMenu" },
      ]),
    );
    const root = await lastProject(() => readFile(preferences(), "utf8"), findGitRoot);
    if (root) await openProject(root);
    else await selectProject();
  })
  .catch((error: unknown) => {
    report(error);
    app.quit();
  });
app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  for (const child of children) child.kill("SIGTERM");
});
