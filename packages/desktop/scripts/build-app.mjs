// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { build } from "esbuild";
import { Arch, build as buildApp, Platform } from "electron-builder";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const desktop = join(root, "packages/desktop");
const staging = join(desktop, "dist");
execFileSync("pnpm", ["build"], { cwd: root, stdio: "inherit" });
await rm(staging, { recursive: true, force: true });
await mkdir(join(staging, "runtime"), { recursive: true });
await cp(join(root, "dist"), join(staging, "runtime"), { recursive: true });
for (const name of ["LICENSE", "THIRD_PARTY_NOTICES.md"])
  await cp(join(root, name), join(staging, "runtime", name));
await build({
  entryPoints: [join(desktop, "src/main.ts")],
  outfile: join(staging, "main.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
  conditions: ["development"],
});
await build({
  entryPoints: [join(desktop, "src/server.ts")],
  outfile: join(staging, "runtime/server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  conditions: ["development"],
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});
await writeFile(
  join(staging, "package.json"),
  JSON.stringify({
    name: "stintwork-desktop",
    productName: "Stintwork",
    version: "0.2.0",
    main: "main.cjs",
  }),
);
await buildApp({
  targets: Platform.MAC.createTarget("dir", Arch.arm64),
  config: {
    appId: "dev.stintwork.app",
    beforeBuild: async () => false,
    productName: "Stintwork",
    electronVersion: "44.10.1",
    electronDist: join(desktop, "node_modules/electron/dist"),
    directories: { app: staging, output: join(desktop, "release") },
    files: ["main.cjs", "package.json"],
    extraResources: [{ from: join(staging, "runtime"), to: "runtime" }],
    mac: { identity: null },
  },
});
execFileSync(
  "codesign",
  ["--force", "--deep", "--sign", "-", join(desktop, "release/mac-arm64/Stintwork.app")],
  { stdio: "inherit" },
);
