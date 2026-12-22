// SPDX-License-Identifier: Apache-2.0

import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { projectRegistry } from "./projects.js";

class Child extends EventEmitter {
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill = vi.fn((signal: NodeJS.Signals) => {
    if (signal === "SIGTERM")
      queueMicrotask(() => {
        this.exitCode = 0;
        this.emit("exit", 0);
      });
    return true;
  });
}
class Window extends EventEmitter {
  focus = vi.fn();
  show = vi.fn();
  destroy = vi.fn();
}
describe("project registry", () => {
  it("reconnects closed windows, drops exited servers, and waits for all servers on quit", async () => {
    const children: Child[] = [];
    const windows: Window[] = [];
    const exited = vi.fn();
    const registry = projectRegistry({
      spawn: () => {
        const child = new Child();
        children.push(child);
        return {
          child: child as unknown as ChildProcess,
          ready: Promise.resolve("http://localhost"),
        };
      },
      window: async () => {
        const window = new Window();
        windows.push(window);
        return window;
      },
      exited,
    });
    await Promise.all([registry.open("a"), registry.open("a")]);
    await registry.open("b");
    expect(children).toHaveLength(2);
    await registry.open("a");
    expect(windows[0].show).toHaveBeenCalledOnce();
    expect(windows[0].focus).toHaveBeenCalledOnce();
    windows[0].emit("closed");
    await registry.open("a");
    expect(children).toHaveLength(2);
    expect(windows).toHaveLength(3);
    children[0].emit("exit", 1);
    expect(exited).toHaveBeenCalledWith("a", windows[2]);
    await registry.open("a");
    windows[1].emit("closed");
    await registry.quit();
    expect(children[1].kill).toHaveBeenCalledWith("SIGTERM");
    expect(children[2].exitCode).toBe(0);
    expect(registry.size).toBe(0);
  });
  it("waits 30 seconds before escalating a stalled server", async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const child = new Child();
      child.kill = vi.fn(() => true);
      const registry = projectRegistry({
        spawn: () => ({ child: child as unknown as ChildProcess, ready: Promise.resolve("url") }),
        window: async () => new Window(),
        exited: vi.fn(),
      });
      await registry.open("a");
      const quitting = registry.quit();
      await vi.advanceTimersByTimeAsync(29_999);
      expect(child.kill.mock.calls.map(([signal]) => signal)).toEqual(["SIGTERM"]);
      await vi.advanceTimersByTimeAsync(1);
      await quitting;
      expect(child.kill.mock.calls.map(([signal]) => signal)).toEqual(["SIGTERM", "SIGKILL"]);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("sending SIGKILL"));
    } finally {
      log.mockRestore();
      vi.useRealTimers();
    }
  });
});
