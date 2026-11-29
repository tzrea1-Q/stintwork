// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from "vitest";
import { chooseProject } from "./choose-project.js";

test("retries invalid selections and returns the Git root", async () => {
  const choose = vi.fn().mockResolvedValueOnce("invalid").mockResolvedValueOnce("nested");
  const invalid = vi.fn();
  const root = await chooseProject(
    choose,
    (path) => {
      if (path === "invalid") throw new Error("not Git");
      return "/project";
    },
    invalid,
  );
  expect(root).toBe("/project");
  expect(invalid).toHaveBeenCalledOnce();
});

test("cancelling exits without a project", async () => {
  expect(
    await chooseProject(
      async () => undefined,
      () => "root",
      async () => {},
    ),
  ).toBeUndefined();
});
