// SPDX-License-Identifier: Apache-2.0
// Server tests must not depend on, or wait for, the coding agents installed on this machine.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

process.env.STINTWORK_SKIP_AGENT_DETECTION = "1";
const directory = mkdtempSync(join(tmpdir(), "stintwork-tests-"));
process.env.STINTWORK_AGENT_CACHE = join(directory, "agents");
afterAll(() => rmSync(directory, { recursive: true, force: true }));
