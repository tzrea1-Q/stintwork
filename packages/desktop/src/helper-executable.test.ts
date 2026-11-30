// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { helperExecutable } from "./helper-executable.js";

test.each(["Stintwork", "Electron"])(
  "resolves the plain %s Helper and falls back if missing",
  (name) => {
    const executable = `/Applications/${name}.app/Contents/MacOS/${name}`;
    const helper = `/Applications/${name}.app/Contents/Frameworks/${name} Helper.app/Contents/MacOS/${name} Helper`;
    expect(helperExecutable(executable, (path) => path === helper)).toBe(helper);
    expect(helperExecutable(executable, () => false)).toBe(executable);
  },
);

test("keeps non-app executables", () => {
  expect(helperExecutable("/usr/local/bin/node", () => true)).toBe("/usr/local/bin/node");
});
