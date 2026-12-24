// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { shouldHideWindow } from "./window-lifecycle.js";

test("only hide macOS windows while the app is not quitting", () => {
  expect(shouldHideWindow("darwin", false)).toBe(true);
  expect(shouldHideWindow("darwin", true)).toBe(false);
  expect(shouldHideWindow("linux", false)).toBe(false);
});
