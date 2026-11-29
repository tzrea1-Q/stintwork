// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from "vitest";
import { lastProject, rememberProject } from "./preferences.js";

test("validates a remembered Git root and ignores missing or invalid preferences", async () => {
  const git = (path: string) => {
    if (path === "/missing") throw Error("missing");
    return "/root";
  };
  expect(await lastProject(async () => '{"lastProject":"/root"}', git)).toBe("/root");
  for (const content of [
    "{}",
    "broken",
    '{"lastProject":"/missing"}',
    '{"lastProject":"/root/nested"}',
  ])
    expect(await lastProject(async () => content, git)).toBeUndefined();
  expect(
    await lastProject(async () => {
      throw Error("missing");
    }, git),
  ).toBeUndefined();
});

test("writes only the successful root", async () => {
  const write = vi.fn();
  await rememberProject("/root", write);
  expect(write).toHaveBeenCalledWith('{"lastProject":"/root"}');
});
