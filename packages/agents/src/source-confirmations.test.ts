// SPDX-License-Identifier: Apache-2.0
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { AgentPreparationEvent } from "./adapter-cache.js";
import {
  isSourceConfirmed,
  readSourceConfirmations,
  recordSourceConfirmation,
} from "./source-confirmations.js";

const event: AgentPreparationEvent = {
  agent: "codex",
  source: "installed",
  reason: "compatible",
  phase: "selected",
  adapterVersion: "1",
  cacheKey: "key",
  lockDigest: "digest",
  executable: { path: "/cli", identity: "identity" },
};

test("records, replaces and matches every reviewed field", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmations-"));
  try {
    await recordSourceConfirmation(dir, event);
    const records = await readSourceConfirmations(dir);
    expect(records).toHaveLength(1);
    expect(isSourceConfirmed(records, event)).toBe(true);
    for (const changed of [
      { agent: "claude" },
      { source: "bundled" },
      { adapterVersion: "2" },
      { cacheKey: "other" },
      { lockDigest: "other" },
      { cacheKey: undefined },
      { lockDigest: undefined },
      { executable: { ...event.executable, path: "/other" } },
      { executable: { ...event.executable, identity: "other" } },
      { executable: { ...event.executable, version: "2.0.0" } },
    ])
      expect(isSourceConfirmed(records, { ...event, ...changed } as AgentPreparationEvent)).toBe(
        false,
      );
    await recordSourceConfirmation(dir, { ...event, cacheKey: "new" });
    expect(await readSourceConfirmations(dir)).toHaveLength(1);
    expect(isSourceConfirmed(await readSourceConfirmations(dir), event)).toBe(false);
    expect(await readdir(dir)).toEqual(["source-confirmations.json"]);
    await writeFile(join(dir, "source-confirmations.json"), "{");
    expect(await readSourceConfirmations(dir)).toEqual([]);
    await writeFile(join(dir, "source-confirmations.json"), "[{}]");
    expect(await readSourceConfirmations(dir)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readers only see complete JSON during replacement", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmations-"));
  try {
    await recordSourceConfirmation(dir, event);
    let done = false;
    const writes = (async () => {
      for (let i = 0; i < 50; i++)
        await recordSourceConfirmation(dir, { ...event, cacheKey: String(i) });
      done = true;
    })();
    while (!done)
      expect(
        JSON.parse(await readFile(join(dir, "source-confirmations.json"), "utf8")),
      ).toHaveLength(1);
    await writes;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("concurrent confirmations retain both agents, including a bundled source", async () => {
  const dir = await mkdtemp(join(tmpdir(), "confirmations-"));
  try {
    const bundled: AgentPreparationEvent = {
      ...event,
      agent: "claude",
      source: "bundled",
      executable: undefined,
    };
    await Promise.all([
      recordSourceConfirmation(dir, event),
      recordSourceConfirmation(dir, bundled),
    ]);
    const records = await readSourceConfirmations(dir);
    expect(records).toHaveLength(2);
    expect(isSourceConfirmed(records, event)).toBe(true);
    expect(isSourceConfirmed(records, bundled)).toBe(true);
    expect(isSourceConfirmed(records, { ...bundled, executable: { path: "/cli" } })).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
