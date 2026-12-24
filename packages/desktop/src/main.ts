// SPDX-License-Identifier: Apache-2.0
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { app, BrowserWindow, dialog, Menu, shell } from "electron";
import { findGitRoot } from "../../cli/src/project.js";
import { chooseProject } from "./choose-project.js";
import { helperExecutable } from "./helper-executable.js";
import { loginPath } from "./login-path.js";
import { lastProject, rememberProject } from "./preferences.js";
import { projectRegistry } from "./projects.js";
import { shouldHideWindow } from "./window-lifecycle.js";

// Finder starts apps with a minimal PATH; servers need the developer's npm and agent CLIs.
let quitting = false;
let desktopPath = process.env.PATH ?? "";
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

const projects = projectRegistry<BrowserWindow>({
  spawn(root) {
    const runtime = join(dirname(app.getAppPath()), "runtime");
    const entry =
      !app.isPackaged && process.env.STINTWORK_DESKTOP_SERVER
        ? process.env.STINTWORK_DESKTOP_SERVER
        : join(runtime, "server.mjs");
    const child = spawn(helperExecutable(process.execPath, existsSync), [entry, root], {
      env: { ...process.env, PATH: desktopPath, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    const ready = new Promise<string>((resolve, reject) => {
      let output = "";
      child.stdout?.on("data", (data: Buffer) => {
        output += data.toString();
        if (output.includes("\n")) {
          try {
            resolve(JSON.parse(output.split("\n")[0]).url);
          } catch (error) {
            reject(error);
          }
        }
      });
      child.stderr?.on("data", (data: Buffer) => console.error(data.toString()));
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`Project server exited: ${code}`)));
    });
    return { child, ready };
  },
  async window(root, url) {
    const window = new BrowserWindow({
      title: `${basename(root)} — Stintwork`,
      backgroundColor: "#f2f2f3",
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    window.on("close", (event) => {
      if (shouldHideWindow(process.platform, quitting)) {
        event.preventDefault();
        // Hiding a full-screen window leaves its empty black space behind on macOS.
        if (window.isFullScreen()) {
          window.once("leave-full-screen", () => window.hide());
          window.setFullScreen(false);
        } else window.hide();
      }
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
      if (target === "stintwork:attention") {
        if (!BrowserWindow.getFocusedWindow()) app.dock?.bounce("critical");
        return { action: "deny" };
      }
      if (target === "stintwork:show") {
        window.show();
        window.focus();
        return { action: "deny" };
      }
      if (new URL(target).origin !== url && ["http:", "https:"].includes(new URL(target).protocol))
        void shell.openExternal(target);
      return { action: "deny" };
    });
    try {
      await window.loadURL(url);
    } catch (error) {
      window.destroy();
      throw error;
    }
    return window;
  },
  exited(root, window) {
    if (window) dialog.showErrorBox("Stintwork", `Project server stopped: ${basename(root)}`);
  },
});
async function openProject(root: string) {
  await projects.open(root);
  await rememberProject(root, (data) => writeFile(preferences(), data));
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
    desktopPath = await loginPath(process.env);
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
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
function showHiddenWindows() {
  const windows = BrowserWindow.getAllWindows();
  for (const window of windows) if (!window.isVisible()) window.show();
  return windows.length;
}
app.on("did-become-active", () => {
  if (
    process.platform === "darwin" &&
    !BrowserWindow.getAllWindows().some((window) => window.isVisible())
  )
    showHiddenWindows();
});
app.on("activate", () => {
  if (!showHiddenWindows()) {
    void lastProject(() => readFile(preferences(), "utf8"), findGitRoot)
      .then((root) => (root ? openProject(root) : selectProject()))
      .catch(report);
  }
});
let quitReady = false;
app.on("before-quit", (event) => {
  if (quitReady) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  void projects.quit().then(() => {
    quitReady = true;
    app.quit();
  });
});
