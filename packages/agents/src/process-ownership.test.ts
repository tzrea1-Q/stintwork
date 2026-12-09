// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { StintProcessAttempt } from "@stintwork/core";
import {
  stopStintProcesses as inspectProcesses,
  type ProcessControl,
  type ProcessIdentity,
} from "./process-ownership.js";

// Pin existing single-scan regressions; retry cases below inject their complete schedule.
const stopStintProcesses: typeof inspectProcesses = (...args) => {
  args[5] ??= { attempts: 1, timeoutMs: 1000 };
  return inspectProcesses(...args);
};

const attempt: StintProcessAttempt = {
  id: "attempt",
  marker: "stintwork-attempt",
  pid: 20,
  owner: { pid: 10, startedAt: "2026-01-01T00:00:00Z", identity: "owner-start" },
  identity: "adapter-start",
  processGroup: true,
};
function processes(rows: ProcessIdentity[]) {
  const table = new Map(rows.map((row) => [row.pid, row]));
  const signal = vi.fn((pid: number, _signal: NodeJS.Signals) => {
    for (const row of table.values())
      if (pid === row.pid || -pid === row.group) {
        if (_signal === "SIGSTOP") table.set(row.pid, { ...row, state: "T" });
        else if (_signal === "SIGCONT") table.set(row.pid, { ...row, state: "S" });
        else table.delete(row.pid);
      }
  });
  const control: ProcessControl = {
    exists: (pid) =>
      pid < 0 ? [...table.values()].some((row) => row.group === -pid) : table.has(pid),
    read: () => [...table.values()],
    signal,
    workingDirectories: () => new Map(),
  };
  return { table, signal, control };
}
const adapter = { pid: 20, group: 20, identity: "adapter-start", command: "stintwork-attempt" };

test("a killed group whose members are exiting or zombies no longer blocks cleanup", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 20, identity: "tool", command: "tool" },
  ]);
  const signal = fake.control.signal;
  fake.control.signal = (pid, value) => {
    if (pid === -20 && value === "SIGKILL") {
      fake.table.set(20, { ...adapter, state: "SE" });
      fake.table.set(21, {
        pid: 21,
        parent: 20,
        group: 20,
        identity: "tool",
        command: "tool",
        state: "Z",
      });
    } else signal(pid, value);
  };
  let now = 0;
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
      },
    }),
  ).resolves.toBeUndefined();
});

test("SIGCONT EPERM is harmless only when an inspected killed group has no live writers", async () => {
  const fake = processes([adapter]);
  const signal = fake.control.signal;
  let killed = false;
  let now = 0;
  let expiredReads = 0;
  let continued = 0;
  fake.control.signal = (pid, value) => {
    if (value === "SIGKILL" && pid === -20) {
      killed = true;
      return;
    }
    if (value === "SIGCONT") {
      continued++;
      throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
    }
    signal(pid, value);
  };
  const read = fake.control.read;
  fake.control.read = () =>
    killed && now >= 5000 && ++expiredReads > 1 ? [{ ...adapter, state: "Z" }] : read();
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
      },
    }),
  ).resolves.toBeUndefined();
  expect(continued).toBeGreaterThan(0);
});

test("SIGCONT EPERM with an identified live writer still blocks cleanup", async () => {
  const fake = processes([adapter]);
  const signal = fake.control.signal;
  let now = 0;
  fake.control.signal = (pid, value) => {
    if (value === "SIGKILL") return;
    if (value === "SIGCONT") throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
    signal(pid, value);
  };
  const failure = await stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
    now: () => now,
    wait: async (ms) => {
      now += ms;
    },
  }).catch((error) => error);
  expect(String(failure)).toContain("Frozen-writer release failed");
  await expect(failure.retryCleanup()).rejects.toThrow("PID 20");
  const read = fake.control.read;
  fake.control.read = () => {
    throw new Error("ps unavailable");
  };
  await expect(failure.retryCleanup()).rejects.toThrow("Cannot inspect remaining writers");
  fake.control.read = read;
  fake.table.delete(20);
  await expect(failure.retryCleanup()).resolves.toBeUndefined();
});

test("the killed process tree can take more than a second to disappear", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 20, identity: "codex", command: "codex" },
    { pid: 22, parent: 21, group: 20, identity: "shell", command: "shell" },
  ]);
  const signal = fake.control.signal;
  let now = 0;
  let killed = false;
  fake.control.signal = (pid, value) => {
    if (pid === -20 && value === "SIGKILL") killed = true;
    else signal(pid, value);
  };
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
        if (killed && now >= 2000) fake.table.clear();
      },
    }),
  ).resolves.toBeUndefined();
  expect(now).toBeGreaterThanOrEqual(2000);
});

test.each(
  ["deadline", "verification", "inspection", "stop-signal", "kill-signal"].flatMap((fault) =>
    [20, 24].map((frozenPid) => ({ fault, frozenPid })),
  ),
)(
  "a $fault failure after freezing PID $frozenPid never leaves the owned Codex tree stopped",
  async ({ fault, frozenPid }) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      const fake = processes([
        adapter,
        { pid: 21, parent: 20, group: 20, identity: "codex", command: "codex app-server" },
        { pid: 22, parent: 21, group: 20, identity: "git", command: "git" },
        { pid: 23, parent: 22, group: 20, identity: "remote", command: "git-remote-https" },
        { pid: 24, parent: 21, group: 24, identity: "shell", command: "zsh -lc snapshot" },
      ]);
      const read = fake.control.read;
      let stopped = false;
      fake.control.read = () => {
        if (stopped && fault === "inspection") throw new Error("ps failed after freeze");
        const leader = fake.table.get(20);
        if (stopped && fault === "verification" && leader) leader.command = "changed title";
        return read();
      };
      const signal = fake.control.signal;
      fake.control.signal = (pid, value) => {
        const target = pid === (frozenPid === 20 ? -20 : frozenPid);
        if (fault === "kill-signal" && target && value === "SIGKILL")
          throw new Error("kill failed");
        signal(pid, value);
        if (value === "SIGSTOP" && target) {
          stopped = true;
          if (fault === "deadline") vi.setSystemTime(Date.now() + 5001);
          if (fault === "stop-signal") throw new Error("uncertain stop delivery");
        }
      };
      const result = stopStintProcesses(attempt, true, fake.control).catch((error) => error);
      await vi.runAllTimersAsync();
      expect(await result).toBeInstanceOf(Error);
      expect(String(await result)).toMatch(/\)\. \S/);
      expect(String(await result)).toContain("Cannot clean up current attempt");
      expect(String(await result)).not.toContain("previous owner");
      expect([...fake.table.values()].filter((row) => row.state?.includes("T"))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  },
);

test("a real-shaped Codex tree with a separate-session shell fits the cleanup budget", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    const fake = processes([
      adapter,
      { pid: 10, group: 10, identity: "owner-start", command: "current server" },
      { pid: 21, parent: 20, group: 20, identity: "codex", command: "codex app-server" },
      { pid: 22, parent: 21, group: 20, identity: "git", command: "git" },
      { pid: 23, parent: 22, group: 20, identity: "remote", command: "git-remote-https" },
      { pid: 24, parent: 21, group: 24, identity: "shell", command: "zsh -lc snapshot" },
    ]);
    const read = fake.control.read;
    fake.control.read = () => {
      vi.setSystemTime(Date.now() + 150);
      return read();
    };
    await expect(stopStintProcesses(attempt, true, fake.control)).resolves.toBeUndefined();
    expect([...fake.table.keys()]).toEqual([10]);
    expect(fake.signal.mock.calls).toContainEqual([24, "SIGKILL"]);
  } finally {
    vi.useRealTimers();
  }
});

test.each(["exec", "exit"])(
  "a separate-session tool can %s before its freeze without stranding its parent",
  async (change) => {
    const shell = {
      pid: 21,
      parent: 20,
      group: 21,
      identity: "shell-start",
      command: "zsh -lc snapshot",
    };
    const fake = processes([adapter, shell]);
    const signal = fake.control.signal;
    fake.control.signal = (pid, value) => {
      signal(pid, value);
      if (value === "SIGSTOP" && pid === -20) {
        if (change === "exit") fake.table.delete(21);
        else fake.table.set(21, { ...shell, command: "zsh" });
      }
    };
    await stopStintProcesses(attempt, true, fake.control);
    expect([...fake.table.values()]).toEqual([]);
  },
);

test.each([false, true])(
  "a group member that creates its own session is never stranded (inspection fails: %s)",
  async (inspectionFails) => {
    const fake = processes([
      adapter,
      { pid: 21, parent: 20, group: 20, identity: "shell", command: "zsh -lc snapshot" },
    ]);
    let detached = false;
    let now = 0;
    const read = fake.control.read;
    fake.control.read = () => {
      if (detached && inspectionFails) throw new Error("ps unavailable");
      return read();
    };
    const signal = fake.control.signal;
    fake.control.signal = (pid, value) => {
      signal(pid, value);
      if (pid === -20 && value === "SIGSTOP") {
        const shell = fake.table.get(21);
        if (!shell) throw new Error("Expected shell");
        fake.table.set(21, { ...shell, group: 21 });
        detached = true;
      }
    };
    const outcome = stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (milliseconds) => {
        now += milliseconds;
      },
    });
    if (inspectionFails) await expect(outcome).rejects.toThrow("Cannot inspect");
    else await expect(outcome).resolves.toBeUndefined();
    expect([...fake.table.values()].filter((row) => row.state?.includes("T"))).toEqual([]);
  },
);

test("an ignored descendant stop waits within the budget instead of spinning or killing a running PID", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 21, identity: "tool", command: "tool", state: "S" },
  ]);
  let now = 0;
  const signal = fake.control.signal;
  fake.control.signal = vi.fn((pid, value) => {
    if (pid === 21 && value === "SIGSTOP") return;
    signal(pid, value);
  });
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (milliseconds) => {
        now += milliseconds;
      },
    }),
  ).rejects.toThrow("waiting for writers to stop");
  expect(
    vi
      .mocked(fake.control.signal)
      .mock.calls.filter(([pid, value]) => pid === 21 && value === "SIGSTOP"),
  ).toHaveLength(1);
  expect(fake.signal.mock.calls).not.toContainEqual([21, "SIGKILL"]);
  expect([...fake.table.values()].filter((row) => row.state?.includes("T"))).toEqual([]);
});

test("a dead server's verified attempt stops its adapter and tools before releasing writers", async () => {
  const fake = processes([
    adapter,
    { pid: 21, group: 20, identity: "tool-start", command: "tool" },
    { pid: 30, group: 30, identity: "unrelated", command: "editor" },
  ]);
  await stopStintProcesses(attempt, false, fake.control);
  expect([...fake.table.keys()]).toEqual([30]);
  expect(fake.signal.mock.calls).toEqual([
    [-20, "SIGSTOP"],
    [-20, "SIGKILL"],
  ]);
});

test.each(["owner", "reused", "marker", "missing-proof", "orphan"])(
  "%s ownership blocks cleanup without signalling any process",
  async (fault) => {
    const recorded = structuredClone(attempt);
    const fake = processes([
      { ...adapter },
      { pid: 21, group: 20, identity: "tool-start", command: "tool" },
    ]);
    if (fault === "owner")
      fake.table.set(10, { pid: 10, group: 10, identity: "owner-start", command: "server" });
    if (fault === "reused") fake.table.set(20, { ...adapter, identity: "reused-start" });
    if (fault === "marker") fake.table.set(20, { ...adapter, command: "unrelated" });
    if (fault === "missing-proof") delete recorded.identity;
    if (fault === "orphan") fake.table.delete(20);
    await expect(stopStintProcesses(recorded, false, fake.control)).rejects.toThrow(
      /No checkpoint or replacement/,
    );
    expect(fake.signal).not.toHaveBeenCalled();
  },
);

test("a reused owner PID does not authorize signalling it or block a verified old adapter", async () => {
  const fake = processes([
    adapter,
    { pid: 10, group: 10, identity: "different-start", command: "editor" },
  ]);
  await stopStintProcesses(attempt, false, fake.control);
  expect([...fake.table.keys()]).toEqual([10]);
  expect(fake.signal.mock.calls).toEqual([
    [-20, "SIGSTOP"],
    [-20, "SIGKILL"],
  ]);
});

test("identity is rechecked immediately before signalling, including a PID reused during inspection", async () => {
  const fake = processes([adapter]);
  let reads = 0;
  const read = fake.control.read;
  fake.control.read = () => {
    if (++reads === 2) fake.table.set(20, { ...adapter, identity: "reused" });
    return read();
  };
  await expect(stopStintProcesses(attempt, false, fake.control)).rejects.toThrow(
    /No checkpoint or replacement/,
  );
  expect(fake.signal).not.toHaveBeenCalled();
});

test("cleanup is bounded and continues an uncertain group after one normal kill attempt", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    const fake = processes([adapter]);
    fake.control.signal = fake.signal.mockImplementation(() => {});
    const outcome = stopStintProcesses(attempt, false, fake.control).catch((error) => error);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await outcome).toBeInstanceOf(Error);
    expect(fake.signal.mock.calls).toEqual([
      [-20, "SIGSTOP"],
      [-20, "SIGKILL"],
      [20, "SIGCONT"],
      [-20, "SIGCONT"],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

test("tool descendants in separate process groups are stopped by verified ancestry before replacement", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 21, identity: "detached-tool", command: "tool" },
    { pid: 22, parent: 21, group: 22, identity: "nested-tool", command: "nested" },
    { pid: 30, group: 30, identity: "editor", command: "unrelated" },
  ]);
  await stopStintProcesses(attempt, false, fake.control);
  expect([...fake.table.keys()]).toEqual([30]);
});

test("a detached parent reused during cleanup never authorizes signalling its unrelated new children", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 21, identity: "tool-start", command: "tool" },
  ]);
  const signal = fake.control.signal;
  fake.control.signal = (pid, value) => {
    signal(pid, value);
    if (pid === 21 && value === "SIGSTOP") {
      fake.table.set(21, { pid: 21, group: 90, identity: "reused-parent", command: "editor" });
      fake.table.set(22, {
        pid: 22,
        parent: 21,
        group: 90,
        identity: "unrelated-child",
        command: "editor-child",
      });
    }
  };
  await expect(stopStintProcesses(attempt, false, fake.control)).rejects.toThrow(
    /No checkpoint or replacement/,
  );
  expect(fake.signal.mock.calls.some(([pid]) => pid === 22)).toBe(false);
  expect(fake.signal.mock.calls).not.toContainEqual([21, "SIGKILL"]);
  expect(fake.table.get(21)?.identity).toBe("reused-parent");
  expect([...fake.table.values()].filter((row) => row.state?.includes("T"))).toEqual([]);
});

test.each([
  ["already observed", true],
  ["already observed", false],
  ["delivered after transport closure", true],
  ["delivered after transport closure", false],
] as const)(
  "an unstarted owned adapter exit %s permits cleanup with no writers (PID/group present: %s)",
  async (timing, present) => {
    const fake = processes([{ pid: 30, group: 30, identity: "editor", command: "unrelated" }]);
    // kill(0) can still see the exited leader/group while ps omits its zombie row.
    fake.control.exists = () => present;
    let observeExit: () => void = () => {};
    const exited = new Promise<void>((resolve) => {
      observeExit = resolve;
    });
    if (timing === "already observed") observeExit();
    else queueMicrotask(observeExit);
    await expect(stopStintProcesses(attempt, true, fake.control, exited)).resolves.toBeUndefined();
    expect(fake.signal).not.toHaveBeenCalled();
    expect([...fake.table.keys()]).toEqual([30]);
  },
);

test("observing this server's adapter exit does not release a surviving orphan tool", async () => {
  const fake = processes([{ pid: 21, group: 20, identity: "surviving-tool", command: "tool" }]);
  await expect(stopStintProcesses(attempt, true, fake.control, Promise.resolve())).rejects.toThrow(
    /No checkpoint or replacement/,
  );
  expect(fake.signal).not.toHaveBeenCalled();
});

test("an observed exit cannot forget a detached writer seen before its parent exited", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 21, identity: "detached-tool", command: "tool" },
  ]);
  let observeExit: () => void = () => {};
  const exited = new Promise<void>((resolve) => {
    observeExit = resolve;
  });
  let reads = 0;
  const read = fake.control.read;
  fake.control.read = () => {
    if (++reads === 2) {
      fake.table.delete(20);
      fake.table.set(21, {
        pid: 21,
        parent: 1,
        group: 21,
        identity: "detached-tool",
        command: "tool",
      });
      observeExit();
    }
    return read();
  };
  await expect(stopStintProcesses(attempt, true, fake.control, exited)).rejects.toThrow(
    /No checkpoint or replacement/,
  );
  expect(fake.signal).not.toHaveBeenCalled();
});

test("a missing leader without a delivered local exit stays blocked within the cleanup budget", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    const fake = processes([]);
    fake.control.exists = () => true;
    const result = stopStintProcesses(
      attempt,
      true,
      fake.control,
      new Promise<void>(() => {}),
    ).catch((error) => error);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toBeInstanceOf(Error);
    expect(fake.signal).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("observing a local exit cannot replace unavailable native writer inspection", async () => {
  const fake = processes([]);
  fake.control.exists = () => true;
  fake.control.read = () => {
    throw new Error("Native inspection unavailable");
  };
  await expect(stopStintProcesses(attempt, true, fake.control, Promise.resolve())).rejects.toThrow(
    /No checkpoint or replacement/,
  );
  expect(fake.signal).not.toHaveBeenCalled();
});

test.each([false, true])(
  "a vanished adapter/group cannot certify a detached writer gone (local owner: %s)",
  async (local) => {
    const fake = processes([
      { pid: 21, parent: 1, group: 21, identity: "detached-tool", command: "tool" },
    ]);
    const read = vi.spyOn(fake.control, "read");
    await expect(stopStintProcesses(attempt, local, fake.control)).rejects.toThrow(
      /No checkpoint or replacement/,
    );
    expect(read).toHaveBeenCalled();
    expect(fake.signal).not.toHaveBeenCalled();
    expect(fake.table.has(21)).toBe(true);
  },
);

test.each(["gone", "reused"] as const)(
  "startup certifies a %s owner/adapter only after inspecting the worktree for other writers",
  async (state) => {
    const fake = processes([
      { pid: 30, group: 30, identity: "editor", command: "unrelated", uid: process.getuid?.() },
      ...(state === "reused"
        ? [
            {
              pid: 10,
              group: 10,
              identity: "new-owner",
              command: "editor",
              uid: process.getuid?.(),
            },
            {
              pid: 20,
              group: 90,
              identity: "new-adapter",
              command: "editor",
              uid: process.getuid?.(),
            },
          ]
        : []),
    ]);
    const directories = vi.fn(
      (pids: readonly number[]) => new Map(pids.map((pid) => [pid, "/outside"])),
    );
    Object.assign(fake.control, { workingDirectories: directories });
    await expect(
      stopStintProcesses(
        {
          ...attempt,
          identity: `${process.getuid?.()}:adapter-start`,
          owner: { ...attempt.owner, identity: `${process.getuid?.()}:owner-start` },
        },
        false,
        fake.control,
        undefined,
        process.cwd(),
      ),
    ).resolves.toBeUndefined();
    expect(directories).toHaveBeenCalled();
    expect(fake.signal).not.toHaveBeenCalled();
    expect(fake.table.has(30)).toBe(true);
  },
);

test.each([
  "cwd",
  "marker",
  "group",
  "unreadable-cwd",
  "new-process",
  "reused-during-scan",
  "missing-uid",
  "unknown-uid",
  "live-owner",
  "live-adapter",
  "inspection-error",
  "scan-budget",
] as const)(
  "startup absence proof blocks %s without signalling a possibly unrelated process",
  async (fault) => {
    const uid = process.getuid?.() as number;
    const recorded = {
      ...attempt,
      identity: `${uid}:adapter`,
      owner: { ...attempt.owner, identity: `${uid}:owner` },
    };
    const writer: ProcessIdentity = {
      pid: 21,
      group: 21,
      parent: 1,
      uid,
      identity: `${uid}:tool`,
      command: "tool",
    };
    const fake = processes([writer]);
    if (fault === "marker") writer.command = `tool --attempt=${attempt.marker}`;
    if (fault === "group") writer.group = 20;
    if (fault === "missing-uid") delete writer.uid;
    if (fault === "unknown-uid") writer.uid = Number.NaN;
    if (fault === "live-owner")
      fake.table.set(10, { ...writer, pid: 10, identity: recorded.owner.identity });
    if (fault === "live-adapter")
      fake.table.set(20, { ...writer, pid: 20, identity: recorded.identity });
    fake.control.workingDirectories = () => {
      if (fault === "new-process") fake.table.set(22, { ...writer, pid: 22 });
      if (fault === "reused-during-scan")
        fake.table.set(21, { ...writer, identity: `${uid}:reused` });
      if (fault === "inspection-error") throw new Error("permission denied");
      if (fault === "scan-budget") vi.advanceTimersByTime(1000);
      return fault === "unreadable-cwd"
        ? new Map()
        : new Map([[21, fault === "cwd" ? `${process.cwd()}/subdirectory` : "/outside"]]);
    };
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      await expect(
        stopStintProcesses(recorded, false, fake.control, undefined, process.cwd()),
      ).rejects.toThrow(/No checkpoint or replacement/);
      expect(fake.signal).not.toHaveBeenCalled();
      expect(fake.table.has(21)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  },
);

test("a stable same-UID process outside the worktree and another UID inside it do not become owned writers", async () => {
  const uid = process.getuid?.() as number;
  const fake = processes([
    { pid: 21, group: 21, uid, identity: `${uid}:editor`, command: "editor" },
    { pid: 22, group: 22, uid: uid + 1, identity: `${uid + 1}:other-user`, command: "other user" },
  ]);
  fake.control.workingDirectories = (pids) => {
    expect(pids).toEqual([21]);
    return new Map([[21, `${process.cwd()}-sibling`]]);
  };
  await expect(
    stopStintProcesses(
      {
        ...attempt,
        identity: `${uid}:adapter`,
        owner: { ...attempt.owner, identity: `${uid}:owner` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
    ),
  ).resolves.toBeUndefined();
  expect(fake.signal).not.toHaveBeenCalled();
});

test.each([
  { cwd: "unrelated/removed-directory", blocked: false },
  { cwd: "unrelated/removed-directory (deleted)", blocked: false },
  { cwd: "canonical/deleted-subdirectory", blocked: true },
  { cwd: "canonical/deleted-subdirectory (deleted)", blocked: true },
  { cwd: "canonical (deleted)", blocked: true },
  { cwd: "recorded/deleted-subdirectory", blocked: true },
  { cwd: "recorded (deleted)", blocked: true },
  { cwd: "recorded/../unrelated/removed-directory", blocked: false },
  { cwd: "unrelated/removed-directory", blocked: false, missing: true },
  { cwd: "recorded/deleted-subdirectory (deleted)", blocked: true, missing: true },
])(
  "deleted cwd $cwd (missing worktree: $missing) is matched lexically against recorded and canonical paths",
  async ({ cwd, blocked, missing }) => {
    const parent = realpathSync(mkdtempSync(join(tmpdir(), "stintwork-deleted-cwd-")));
    const canonical = join(parent, "canonical");
    const recorded = join(parent, "recorded");
    mkdirSync(canonical);
    symlinkSync(canonical, recorded, "dir");
    if (missing) rmSync(canonical, { recursive: true });
    const uid = process.getuid?.() as number;
    const fake = processes([{ pid: 21, group: 21, uid, identity: `${uid}:tool`, command: "tool" }]);
    fake.control.workingDirectories = () => new Map([[21, `${parent}/${cwd}`]]);
    try {
      const result = stopStintProcesses(
        {
          ...attempt,
          identity: `${uid}:adapter`,
          owner: { ...attempt.owner, identity: `${uid}:owner` },
        },
        false,
        fake.control,
        undefined,
        recorded,
      );
      if (blocked) await expect(result).rejects.toThrow("Live possible writer: PID 21");
      else await expect(result).resolves.toBeUndefined();
      expect(fake.signal).not.toHaveBeenCalled();
      expect(fake.table.has(21)).toBe(true);
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  },
);

test("startup absence proof ignores zombie rows even with old ownership links and no cwd", async () => {
  const uid = process.getuid?.() as number;
  const recorded = {
    ...attempt,
    identity: `${uid}:adapter`,
    owner: { ...attempt.owner, identity: `${uid}:owner` },
  };
  const fake = processes([
    { pid: 10, group: 10, uid, identity: recorded.owner.identity, command: "(server)", state: "Z" },
    { pid: 20, group: 20, uid, identity: recorded.identity, command: "(adapter)", state: "Z+" },
    { pid: 21, group: 20, uid, identity: `${uid}:tool`, command: "stintwork-attempt", state: "Z" },
  ]);
  const cwd = vi.spyOn(fake.control, "workingDirectories");
  await expect(
    stopStintProcesses(recorded, false, fake.control, undefined, process.cwd()),
  ).resolves.toBeUndefined();
  expect(cwd).toHaveBeenCalledWith([], undefined, expect.any(Number));
  expect(fake.signal).not.toHaveBeenCalled();
});

test.each(["gone", "reused", "zombie", "live", "read-error", "budget", "old-writer"] as const)(
  "an unreadable cwd gets a final identity check before blocking: %s",
  async (outcome) => {
    const uid = process.getuid?.() as number;
    const row = { pid: 21, group: 21, uid, identity: `${uid}:git`, command: "(git)" };
    const fake = processes([row]);
    let afterCwd = 0;
    let inspected = false;
    const read = fake.control.read;
    fake.control.workingDirectories = () => {
      inspected = true;
      return new Map();
    };
    fake.control.read = () => {
      // Keep the process in the post-lsof snapshot; force the exit/reuse only on re-inspection.
      if (inspected && ++afterCwd === 2) {
        if (outcome === "gone") fake.table.delete(21);
        if (outcome === "reused") fake.table.set(21, { ...row, identity: `${uid}:replacement` });
        if (outcome === "zombie") fake.table.set(21, { ...row, state: "Z" });
        if (outcome === "old-writer") {
          fake.table.delete(21);
          fake.table.set(22, { ...row, pid: 22, command: "stintwork-attempt" });
        }
        if (outcome === "read-error") throw new Error("Native inspection unavailable");
        if (outcome === "budget") vi.advanceTimersByTime(1000);
      }
      return read();
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const result = stopStintProcesses(
        {
          ...attempt,
          identity: `${uid}:adapter`,
          owner: { ...attempt.owner, identity: `${uid}:owner` },
        },
        false,
        fake.control,
        undefined,
        process.cwd(),
      );
      if (["live", "read-error", "budget", "old-writer"].includes(outcome))
        await expect(result).rejects.toThrow(/No checkpoint or replacement/);
      else await expect(result).resolves.toBeUndefined();
      expect(afterCwd).toBe(2);
      expect(fake.signal).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  },
);

test.each([
  "stable-tree",
  "new-child",
  "root-reused",
  "parent-reused",
  "reparented-child",
  "foreign-git",
  "missing-root",
] as const)(
  "startup excludes only identity-verified current-server ancestry: %s",
  async (interleaving) => {
    const uid = process.getuid?.() as number;
    const server = {
      pid: process.pid,
      parent: 1,
      group: process.pid,
      uid,
      identity: `${uid}:current-server`,
      command: "server",
    };
    const parent = {
      pid: 31,
      parent: server.pid,
      group: 31,
      uid,
      identity: `${uid}:current-child`,
      command: "arbitrary child",
    };
    const child = {
      pid: 32,
      parent: parent.pid,
      group: 32,
      uid,
      identity: `${uid}:current-grandchild`,
      command: "(git)",
    };
    const fake = processes([server, ...(interleaving === "new-child" ? [] : [parent, child])]);
    if (interleaving === "missing-root") fake.table.delete(server.pid);
    if (interleaving === "foreign-git")
      fake.table.set(21, { ...child, pid: 21, parent: 1, identity: `${uid}:foreign` });
    const cwd = vi.fn(() => {
      if (interleaving === "new-child") {
        fake.table.set(parent.pid, parent);
        fake.table.set(child.pid, child);
      }
      if (interleaving === "root-reused")
        fake.table.set(server.pid, { ...server, identity: `${uid}:reused-server` });
      if (interleaving === "parent-reused")
        fake.table.set(parent.pid, { ...parent, identity: `${uid}:reused-parent` });
      if (interleaving === "reparented-child") fake.table.set(child.pid, { ...child, parent: 1 });
      return new Map<number, string>();
    });
    fake.control.workingDirectories = cwd;
    const result = stopStintProcesses(
      {
        ...attempt,
        identity: `${uid}:adapter`,
        owner: { ...attempt.owner, identity: `${uid}:old-server` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
    );
    if (["stable-tree", "new-child"].includes(interleaving))
      await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toThrow(/No checkpoint or replacement/);
    // No cwd is needed for our proven tree, regardless of commands or process groups.
    expect(cwd).toHaveBeenCalledWith(
      interleaving === "foreign-git" ? [21] : interleaving === "missing-root" ? [31, 32] : [],
      undefined,
      expect.any(Number),
    );
    expect(fake.signal).not.toHaveBeenCalled();
    expect(fake.table.has(child.pid)).toBe(true);
  },
);

test.each([
  { start: "Mon Oct 26 11:08:53 2026", older: true },
  { start: "Mon Oct 26 11:08:54 2026", older: true },
  { start: "Mon Oct 26 11:08:55 2026", older: false },
  { start: "Mon Oct 26 11:08:56 2026", older: false },
  { start: "Sun Oct 25 23:59:59 2026", older: true },
  { start: "Wed Dec 31 23:59:59 2025", older: true },
  { start: "Mon Oct  5 11:08:54 2026", older: true },
  { start: "unparseable", older: false },
  { start: "Mon Oct 26 25:00:00 2026", older: false },
  { start: "Mon Feb 30 11:08:54 2026", older: false },
  { start: "Tue Oct 26 11:08:54 2026", older: false },
  { start: "Mon Oct 26 11:08:54 2026 trailing", older: false },
  { start: "2026-10-25T11:08:54Z", older: false },
  { start: "Mon Oct 26 11:08:54 2026", attemptStart: "unknown", older: false },
  { start: "Mon Oct 26 11:08:54 2026", wrongUid: true, older: false },
])(
  "worktree cwd start $start (attempt: $attemptStart, wrong UID: $wrongUid) predates the attempt only when proven: $older",
  async ({ start, attemptStart = "Mon Oct 26 11:08:55 2026", wrongUid, older }) => {
    const uid = process.getuid?.() as number;
    const row = {
      pid: 21,
      group: 21,
      uid,
      identity: `${wrongUid ? uid + 1 : uid}:${start}`,
      command: "arbitrary terminal/editor/watcher",
    };
    const fake = processes([row]);
    const directory = `${process.cwd()}/subdirectory (deleted)`;
    fake.control.workingDirectories = () => new Map([[row.pid, directory]]);
    const result = stopStintProcesses(
      {
        ...attempt,
        identity: `${uid}:${attemptStart}`,
        owner: { ...attempt.owner, identity: `${uid}:old-server` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
    );
    if (older) await expect(result).resolves.toBeUndefined();
    else
      await expect(result).rejects.toThrow(
        `Live possible writer: PID 21 (${row.command}), cwd ${directory}`,
      );
    expect(fake.signal).not.toHaveBeenCalled();
    expect(fake.table.get(21)).toBe(row);
  },
);

test.each(["cwd", "group", "marker", "unreadable-cwd"] as const)(
  "ownership guidance bounds a long suspect command without losing PID/cwd: %s",
  async (link) => {
    const uid = process.getuid?.() as number;
    const command = `writer ${"x".repeat(4000)}${link === "marker" ? " --attempt=stintwork-attempt" : ""}`;
    const fake = processes([
      {
        pid: 21,
        group: link === "group" ? 20 : 21,
        uid,
        identity: `${uid}:Mon Oct 26 11:08:56 2026`,
        command,
      },
    ]);
    const directory = `${process.cwd()}/subdirectory`;
    fake.control.workingDirectories = () =>
      link === "unreadable-cwd" ? new Map() : new Map([[21, directory]]);
    const error = await stopStintProcesses(
      {
        ...attempt,
        identity: `${uid}:Mon Oct 26 11:08:55 2026`,
        owner: { ...attempt.owner, identity: `${uid}:old-server` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
    ).catch((error) => error);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain(`21 (${command.slice(0, 119)}…)`);
    expect(error.message).not.toContain(command);
    expect(error.message.length).toBeLessThan(800 + directory.length);
    if (link === "cwd") expect(error.message).toContain(`cwd ${directory}`);
    expect(fake.signal).not.toHaveBeenCalled();
  },
);

test("a repeated daylight-saving hour cannot prove which process started first", async () => {
  vi.stubEnv("TZ", "America/Los_Angeles");
  try {
    const uid = process.getuid?.() as number;
    // 01:15 in the second occurrence is later than 01:45 in the first occurrence.
    const fake = processes([
      { pid: 21, group: 21, uid, identity: `${uid}:Sun Nov  1 01:15:00 2026`, command: "writer" },
    ]);
    fake.control.workingDirectories = () => new Map([[21, process.cwd()]]);
    await expect(
      stopStintProcesses(
        {
          ...attempt,
          identity: `${uid}:Sun Nov  1 01:45:00 2026`,
          owner: { ...attempt.owner, identity: `${uid}:old-server` },
        },
        false,
        fake.control,
        undefined,
        process.cwd(),
      ),
    ).rejects.toThrow("Live possible writer: PID 21");
    expect(fake.signal).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});

test.each(["reused", "group", "marker", "later-child"] as const)(
  "a pre-attempt cwd process cannot hide stronger writer evidence or later children: %s",
  async (link) => {
    const uid = process.getuid?.() as number;
    const old = `${uid}:Mon Oct 26 11:08:54 2026`;
    const row = {
      pid: 21,
      group: link === "group" ? 20 : 21,
      uid,
      identity: old,
      command: link === "marker" ? "stintwork-attempt" : "terminal",
    };
    const fake = processes([row]);
    if (link === "later-child")
      fake.table.set(22, {
        ...row,
        pid: 22,
        parent: 21,
        group: 22,
        identity: `${uid}:Mon Oct 26 11:08:56 2026`,
        command: "later child",
      });
    fake.control.workingDirectories = (pids) => {
      if (link === "reused")
        fake.table.set(21, { ...row, identity: `${uid}:Mon Oct 26 11:08:53 2026` });
      return new Map(pids.map((pid) => [pid, process.cwd()]));
    };
    await expect(
      stopStintProcesses(
        {
          ...attempt,
          identity: `${uid}:Mon Oct 26 11:08:55 2026`,
          owner: { ...attempt.owner, identity: `${uid}:old-server` },
        },
        false,
        fake.control,
        undefined,
        process.cwd(),
      ),
    ).rejects.toThrow(
      link === "later-child" ? "Live possible writer: PID 22" : /No checkpoint or replacement/,
    );
    expect(fake.signal).not.toHaveBeenCalled();
  },
);

test.each([
  "gone",
  "zombies",
  "owner-live",
  "adapter-live",
  "owner-reused",
  "adapter-reused",
  "writer",
  "inspection-error",
  "cwd-error",
  "budget",
  "own-child",
  "unrecorded-group",
  "pre-attempt",
] as const)(
  "an attempt without prepared ownership metadata uses native absence proof without signals: %s",
  async (state) => {
    const uid = process.getuid?.() as number;
    const recorded: StintProcessAttempt = {
      id: "native-attempt",
      pid: 20,
      marker: null,
      owner: { pid: 10, startedAt: "2026-10-26T11:00:00Z" },
    };
    const row = { pid: 21, group: 21, uid, identity: `${uid}:tool`, command: "tool" };
    const fake = processes([]);
    if (state === "zombies") {
      fake.table.set(10, { ...row, pid: 10, state: "Z" });
      fake.table.set(20, { ...row, pid: 20, state: "Z" });
    }
    if (state.startsWith("owner-")) {
      if (state === "owner-reused") recorded.owner.identity = `${uid}:old-owner`;
      fake.table.set(10, { ...row, pid: 10, identity: `${uid}:current-owner` });
    }
    if (state.startsWith("adapter-")) {
      if (state === "adapter-reused") recorded.identity = `${uid}:old-adapter`;
      fake.table.set(20, { ...row, pid: 20, identity: `${uid}:current-adapter` });
    }
    if (state === "writer") fake.table.set(row.pid, row);
    if (state === "unrecorded-group") fake.table.set(row.pid, { ...row, group: 20 });
    if (state === "own-child") {
      fake.table.set(process.pid, { ...row, pid: process.pid, identity: `${uid}:current-server` });
      fake.table.set(row.pid, { ...row, parent: process.pid });
    }
    if (state === "pre-attempt") {
      recorded.identity = `${uid}:Mon Oct 26 11:08:55 2026`;
      fake.table.set(row.pid, { ...row, identity: `${uid}:Mon Oct 26 11:08:54 2026` });
    }
    if (state === "inspection-error")
      fake.control.read = () => {
        throw new Error("ps denied");
      };
    const cwd = vi.fn((pids: readonly number[]) => {
      if (state === "cwd-error") throw new Error("cwd inspection failed");
      if (state === "budget") vi.advanceTimersByTime(1000);
      return new Map(
        pids.map((pid) => [
          pid,
          ["writer", "pre-attempt"].includes(state) ? process.cwd() : "/outside",
        ]),
      );
    });
    fake.control.workingDirectories = cwd;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const result = stopStintProcesses(recorded, false, fake.control, undefined, process.cwd());
      if (
        [
          "owner-live",
          "adapter-live",
          "writer",
          "inspection-error",
          "cwd-error",
          "budget",
        ].includes(state)
      )
        await expect(result).rejects.toThrow(/No checkpoint or replacement/);
      else {
        await expect(result).resolves.toBeUndefined();
        expect(cwd).toHaveBeenCalledOnce();
      }
      expect(fake.signal).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  },
);

test("orphan inspection retries a process that outlives the immediate cwd recheck but exits before the next scan", async () => {
  const uid = process.getuid?.() as number;
  const fake = processes([
    { pid: 21, group: 21, uid, identity: `${uid}:transient`, command: "transient job" },
  ]);
  let now = 0;
  const wait = vi.fn(async (milliseconds: number) => {
    now += milliseconds;
    fake.table.delete(21);
  });
  const cwd = vi.spyOn(fake.control, "workingDirectories");
  await expect(
    stopStintProcesses(
      {
        ...attempt,
        identity: `${uid}:adapter`,
        owner: { ...attempt.owner, identity: `${uid}:owner` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
      { attempts: 4, intervalMs: 500, timeoutMs: 3000, now: () => now, wait },
    ),
  ).resolves.toBeUndefined();
  expect(wait).toHaveBeenCalledExactlyOnceWith(500);
  expect(cwd).toHaveBeenCalledTimes(2);
  expect(fake.signal).not.toHaveBeenCalled();
});

test.each([
  "churn",
  "persistent",
  "switch-first",
  "writer-late",
  "writer-gone",
  "error-clean",
  "errors-all",
  "error-final",
  "cwd-error-clean",
  "cwd-errors-all",
  "cwd-writer-late",
] as const)(
  "the final bounded orphan scan classifies identities across complete inspections: %s",
  async (scenario) => {
    const uid = process.getuid?.() as number;
    const base = { pid: 21, group: 21, uid, identity: `${uid}:first`, command: "transient" };
    const fake = processes([]);
    let scan = 0;
    let now = 0;
    const read = fake.control.read;
    fake.control.read = () => {
      if (
        scenario === "errors-all" ||
        (scenario === "error-clean" && scan === 0) ||
        (scenario === "error-final" && scan === 3)
      )
        throw new Error("Native inspection failed");
      return read();
    };
    const update = () => {
      fake.table.clear();
      if (["writer-gone", "error-clean", "cwd-error-clean"].includes(scenario) && scan > 0) return;
      fake.table.set(21, {
        ...base,
        identity: scenario === "churn" ? `${uid}:identity-${scan}` : base.identity,
        command:
          (scenario === "writer-late" && scan === 3) || scenario === "writer-gone"
            ? "stintwork-attempt"
            : base.command,
      });
      if (scenario === "switch-first")
        fake.table.set(22, {
          ...base,
          pid: 22,
          identity: `${uid}:persistent`,
          command: "persistent unknown",
        });
    };
    update();
    const cwd = vi.fn(() => {
      if (scenario === "cwd-errors-all" || (scenario === "cwd-error-clean" && scan === 0))
        throw new Error("Native cwd inspection failed");
      if (scenario === "cwd-writer-late" && scan === 3)
        return new Map([[21, `${process.cwd()}/deleted-subdir (deleted)`]]);
      return scenario === "switch-first" && scan > 0
        ? new Map([[21, "/outside"]])
        : new Map<number, string>();
    });
    fake.control.workingDirectories = cwd;
    const wait = vi.fn(async (milliseconds: number) => {
      now += milliseconds;
      scan++;
      update();
    });
    const result = stopStintProcesses(
      {
        ...attempt,
        identity: `${uid}:adapter`,
        owner: { ...attempt.owner, identity: `${uid}:owner` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
      { attempts: 4, intervalMs: 500, timeoutMs: 3000, now: () => now, wait },
    );
    if (["churn", "writer-gone", "error-clean", "cwd-error-clean"].includes(scenario))
      await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toThrow(/No checkpoint or replacement/);
    expect(wait).toHaveBeenCalledTimes(
      ["writer-gone", "error-clean", "cwd-error-clean"].includes(scenario) ? 1 : 3,
    );
    if (scenario === "writer-gone") expect(cwd).toHaveBeenCalledTimes(2);
    expect(fake.signal).not.toHaveBeenCalled();
  },
);

test("default orphan inspection takes four scans with bounded scheduled waits", async () => {
  const uid = process.getuid?.() as number;
  const fake = processes([
    { pid: 21, group: 21, uid, identity: `${uid}:persistent`, command: "unknown" },
  ]);
  const cwd = vi.spyOn(fake.control, "workingDirectories");
  vi.useFakeTimers();
  try {
    const result = inspectProcesses(
      {
        ...attempt,
        identity: `${uid}:adapter`,
        owner: { ...attempt.owner, identity: `${uid}:owner` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
    );
    const rejected = expect(result).rejects.toThrow(
      "Cannot inspect working directory for live PID 21",
    );
    expect(cwd).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1500);
    await rejected;
    expect(cwd).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.signal).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test.each(["churn", "writer", "unreadable"] as const)(
  "slow startup scans remain safe with %s",
  async (scenario) => {
    const uid = process.getuid?.() as number;
    const fake = processes([]);
    let now = 0;
    let scan = 0;
    const read = fake.control.read;
    fake.control.read = () => {
      now += 300;
      return read();
    };
    fake.control.workingDirectories = () => {
      now += 300;
      return scenario === "writer" ? new Map([[21, process.cwd()]]) : new Map();
    };
    const update = () =>
      fake.table.set(21, {
        pid: 21,
        group: 21,
        uid,
        identity: `${uid}:${scenario === "churn" ? scan : "persistent"}`,
        command: "unrelated process",
      });
    update();
    const result = inspectProcesses(
      {
        ...attempt,
        identity: `${uid}:adapter`,
        owner: { ...attempt.owner, identity: `${uid}:owner` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
      {
        now: () => now,
        wait: async (ms) => {
          now += ms;
          scan++;
          update();
        },
      },
    );
    if (scenario === "churn") await expect(result).resolves.toBeUndefined();
    else
      await expect(result).rejects.toThrow(
        scenario === "writer" ? "Live possible writer" : "Cannot inspect working directory",
      );
    expect(now).toBeGreaterThan(3000);
    expect(scan).toBe(3);
    expect(fake.signal).not.toHaveBeenCalled();
  },
);

test("orphan scan shares its remaining budget across native reads, cwd inspection and waits", async () => {
  const uid = process.getuid?.() as number;
  const fake = processes([
    { pid: 21, group: 21, uid, identity: `${uid}:persistent`, command: "unknown" },
  ]);
  let now = 0;
  const read = fake.control.read;
  const timedRead = vi.fn((timeout?: number) => {
    if (timeout !== undefined) now += 200;
    return read();
  });
  fake.control.read = timedRead;
  const cwd = vi.fn((_pids: readonly number[], _platform?: NodeJS.Platform, timeout?: number) => {
    expect(timeout).toBe(800);
    now += 200;
    return new Map<number, string>();
  });
  fake.control.workingDirectories = cwd;
  const wait = vi.fn(async (milliseconds: number) => {
    now += milliseconds;
  });
  await expect(
    inspectProcesses(
      {
        ...attempt,
        identity: `${uid}:adapter`,
        owner: { ...attempt.owner, identity: `${uid}:owner` },
      },
      false,
      fake.control,
      undefined,
      process.cwd(),
      { attempts: 4, intervalMs: 500, timeoutMs: 1000, now: () => now, wait },
    ),
  ).rejects.toThrow("Cannot inspect working directory");
  expect(timedRead.mock.calls.map(([timeout]) => timeout)).toEqual([undefined, 1000, 600, 400]);
  expect(wait).toHaveBeenCalledExactlyOnceWith(200);
  expect(now).toBe(1000);
  expect(cwd).toHaveBeenCalledOnce();
  expect(fake.signal).not.toHaveBeenCalled();
});

test("slow process scans still freeze and kill the verified tree", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 21, identity: "tool", command: "tool" },
  ]);
  let now = 0;
  const read = fake.control.read;
  fake.control.read = () => {
    now += 300;
    return read();
  };
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
      },
    }),
  ).resolves.toBeUndefined();
  expect(fake.signal).toHaveBeenCalledWith(-20, "SIGKILL");
  expect(fake.table.size).toBe(0);
});

test("an unstarted adapter already absent does not wait for a missing exit event", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    const fake = processes([]);
    let settled = false;
    const outcome = stopStintProcesses(
      attempt,
      true,
      fake.control,
      new Promise<void>(() => {}),
    ).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    await outcome;
    expect(fake.signal).not.toHaveBeenCalled();
  } finally {
    await vi.runAllTimersAsync();
    vi.useRealTimers();
  }
});

test("an unstarted adapter disappearing during inspection does not wait for its exit event", async () => {
  const fake = processes([]);
  const read = fake.control.read;
  let reads = 0;
  let now = 0;
  fake.control.read = (timeout) => {
    if (++reads === 2) fake.table.set(20, adapter);
    return read(timeout);
  };
  await expect(
    stopStintProcesses(attempt, true, fake.control, new Promise<void>(() => {}), undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
        fake.table.delete(20);
      },
    }),
  ).resolves.toBeUndefined();
  expect(now).toBe(10);
  expect(fake.signal).not.toHaveBeenCalled();
});

test("uninspectable unstarted ownership fails closed without waiting for the budget", async () => {
  const fake = processes([]);
  fake.control.read = () => {
    throw new Error("inspection denied");
  };
  let waited = false;
  await expect(
    stopStintProcesses(attempt, true, fake.control, new Promise<void>(() => {}), undefined, {
      wait: async () => {
        waited = true;
      },
    }),
  ).rejects.toThrow("Cannot inspect the adapter");
  expect(waited).toBe(false);
});

test("absence cannot bypass missing process-group ownership proof", async () => {
  const fake = processes([]);
  await expect(
    stopStintProcesses(
      { ...attempt, processGroup: false },
      true,
      fake.control,
      new Promise<void>(() => {}),
    ),
  ).rejects.toThrow("no process-group ownership proof");
  expect(fake.signal).not.toHaveBeenCalled();
});

test("an identity-matched exiting writer does not consume the freeze budget", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 21, identity: "tool", command: "tool", state: "E" },
  ]);
  let now = 0;
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
      },
    }),
  ).resolves.toBeUndefined();
  expect(now).toBe(0);
  expect(fake.signal).not.toHaveBeenCalledWith(21, "SIGSTOP");
});

test("group members already exiting do not hold the freeze or exit budget", async () => {
  const child = { pid: 21, parent: 20, group: 20, identity: "tool", command: "tool", state: "E" };
  const fake = processes([adapter, child]);
  const signal = fake.control.signal;
  fake.control.signal = (pid, value) => {
    signal(pid, value);
    if (pid === -20 && value === "SIGSTOP") fake.table.set(21, child);
    if (pid === -20 && value === "SIGKILL") {
      fake.table.set(20, { ...adapter, state: "E" });
      fake.table.set(21, child);
    }
  };
  let now = 0;
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
      },
    }),
  ).resolves.toBeUndefined();
  expect(now).toBe(0);
});

test("an entirely exiting owned tree is already quiescent", async () => {
  const fake = processes([
    { ...adapter, state: "E" },
    { pid: 21, parent: 20, group: 21, identity: "tool", command: "tool", state: "E" },
  ]);
  let waited = false;
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      wait: async () => {
        waited = true;
      },
    }),
  ).resolves.toBeUndefined();
  expect(fake.signal).not.toHaveBeenCalled();
  expect(waited).toBe(false);
});

test("a vanished unstarted adapter with an observed exiting descendant does not wait", async () => {
  const fake = processes([
    adapter,
    { pid: 21, parent: 20, group: 21, identity: "tool", command: "tool", state: "E" },
  ]);
  const read = fake.control.read;
  let reads = 0;
  fake.control.read = (timeout) => {
    if (++reads === 2) fake.table.delete(20);
    return read(timeout);
  };
  let now = 0;
  await expect(
    stopStintProcesses(attempt, true, fake.control, new Promise<void>(() => {}), undefined, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
      },
    }),
  ).resolves.toBeUndefined();
  expect(now).toBe(0);
  expect(fake.signal).not.toHaveBeenCalled();
});

test("an unverified process found after SIGKILL blocks immediately", async () => {
  const fake = processes([adapter]);
  const signal = fake.control.signal;
  fake.control.signal = (pid, value) => {
    signal(pid, value);
    if (pid === -20 && value === "SIGKILL")
      fake.table.set(99, {
        pid: 99,
        parent: 1,
        group: 20,
        identity: "unknown",
        command: "unknown writer",
        state: "S",
      });
  };
  let waited = false;
  await expect(
    stopStintProcesses(attempt, true, fake.control, undefined, undefined, {
      wait: async () => {
        waited = true;
      },
    }),
  ).rejects.toThrow("Live possible writer: PID 99");
  expect(waited).toBe(false);
});

test("a delayed local exit permits an unstarted adapter's zombie to clear", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    const fake = processes([]);
    fake.control.exists = () => true;
    const exit = new Promise<void>((resolve) => {
      setTimeout(resolve, 30);
    });
    const outcome = stopStintProcesses(attempt, true, fake.control, exit);
    const result = outcome.catch((error) => error);
    await vi.advanceTimersByTimeAsync(31);
    expect(await result).toBeUndefined();
    expect(fake.signal).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("a delayed local exit cannot excuse an unverified surviving writer", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  try {
    const fake = processes([
      { pid: 21, parent: 20, group: 20, identity: "writer", command: "writer", state: "S" },
    ]);
    fake.control.exists = () => true;
    const exit = new Promise<void>((resolve) => {
      setTimeout(resolve, 30);
    });
    const outcome = stopStintProcesses(attempt, true, fake.control, exit).catch((error) => error);
    await vi.advanceTimersByTimeAsync(31);
    expect(await outcome).toBeInstanceOf(Error);
    expect(fake.signal).not.toHaveBeenCalled();
    expect(fake.table.has(21)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
