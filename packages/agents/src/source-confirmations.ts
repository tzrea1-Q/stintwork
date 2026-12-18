// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { AgentPreparationEvent } from "./adapter-cache.js";

export type SourceConfirmation = {
  agent: AgentPreparationEvent["agent"];
  source: AgentPreparationEvent["source"];
  executablePath: string | null;
  executableIdentity: string | null;
  executableVersion: string | null;
  adapterVersion: string;
  cacheKey: string;
  lockDigest: string;
};

function confirmation(event: AgentPreparationEvent): SourceConfirmation | undefined {
  if (
    (event.source === "installed" && !event.executable?.path) ||
    !event.cacheKey ||
    !event.lockDigest
  )
    return undefined;
  return {
    agent: event.agent,
    source: event.source,
    executablePath: event.executable?.path ?? null,
    executableIdentity: event.executable?.identity ?? null,
    executableVersion: event.executable?.version ?? null,
    adapterVersion: event.adapterVersion,
    cacheKey: event.cacheKey,
    lockDigest: event.lockDigest,
  };
}

function valid(value: unknown): value is SourceConfirmation {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    (record.agent === "claude" || record.agent === "codex") &&
    (record.source === "installed" || record.source === "bundled") &&
    (typeof record.executablePath === "string"
      ? !!record.executablePath
      : record.executablePath === null && record.source === "bundled") &&
    (typeof record.executableIdentity === "string" || record.executableIdentity === null) &&
    (typeof record.executableVersion === "string" || record.executableVersion === null) &&
    typeof record.adapterVersion === "string" &&
    typeof record.cacheKey === "string" &&
    !!record.cacheKey &&
    typeof record.lockDigest === "string" &&
    !!record.lockDigest
  );
}

export async function readSourceConfirmations(directory: string): Promise<SourceConfirmation[]> {
  try {
    const records: unknown = JSON.parse(
      await readFile(join(directory, "source-confirmations.json"), "utf8"),
    );
    return Array.isArray(records) &&
      records.every(valid) &&
      new Set(records.map((r) => r.agent)).size === records.length
      ? records
      : [];
  } catch {
    return [];
  }
}

export function isSourceConfirmed(
  records: SourceConfirmation[],
  event: AgentPreparationEvent,
): boolean {
  const current = confirmation(event);
  return (
    !!current &&
    records.some(
      (record) =>
        valid(record) &&
        record.agent === current.agent &&
        record.source === current.source &&
        record.executablePath === current.executablePath &&
        record.executableIdentity === current.executableIdentity &&
        record.executableVersion === current.executableVersion &&
        record.adapterVersion === current.adapterVersion &&
        record.cacheKey === current.cacheKey &&
        record.lockDigest === current.lockDigest,
    )
  );
}

const pending = new Map<string, Promise<void>>();

export function recordSourceConfirmation(
  directory: string,
  event: AgentPreparationEvent,
): Promise<void> {
  const key = resolve(directory);
  const previous = pending.get(key) ?? Promise.resolve();
  const write = previous.catch(() => {}).then(() => writeConfirmation(key, event));
  pending.set(key, write);
  void write
    .finally(() => {
      if (pending.get(key) === write) pending.delete(key);
    })
    .catch(() => {});
  return write;
}

async function writeConfirmation(directory: string, event: AgentPreparationEvent): Promise<void> {
  const record = confirmation(event);
  if (!record || !valid(record)) throw new Error("Incomplete agent source confirmation.");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const records = (await readSourceConfirmations(directory)).filter(
    (item) => item.agent !== record.agent,
  );
  const temporary = join(directory, `.source-confirmations-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify([...records, record]), { mode: 0o600, flag: "wx" });
    await rename(temporary, join(directory, "source-confirmations.json"));
  } finally {
    await rm(temporary, { force: true });
  }
}
