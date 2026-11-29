// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { loginPath } from "./login-path.js";

describe("desktop login PATH", () => {
  it("extracts the marked login PATH and merges it before the inherited PATH", async () => {
    const calls: string[] = [];
    const result = await loginPath(
      { SHELL: "/shell", PATH: "/bin:/old" },
      async (command, args) => {
        calls.push(command);
        expect(args[0]).toBe("-ilc");
        const marker = args[1].match(/STINTWORK_PATH_[a-f0-9]+/)?.[0];
        return `noise\n${marker}/new:/bin:/new${marker}\nnoise`;
      },
    );
    expect(result).toBe("/new:/bin:/old");
    expect(calls).toEqual(["/shell"]);
  });
  it("falls back through launchctl to the inherited PATH", async () => {
    const calls: string[] = [];
    const run = async (command: string) => {
      calls.push(command);
      if (command !== "launchctl") throw new Error("timeout");
      return "/launch:/bin\n";
    };
    expect(await loginPath({ PATH: "/bin" }, run, () => "/account-shell")).toBe("/launch:/bin");
    expect(calls).toEqual(["/account-shell", "launchctl"]);
    expect(
      await loginPath(
        { PATH: "/bin" },
        async () => {
          throw new Error("failed");
        },
        () => null,
      ),
    ).toBe("/bin");
  });
});
