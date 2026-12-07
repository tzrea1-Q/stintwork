// SPDX-License-Identifier: Apache-2.0
// Server tests must not depend on, or wait for, the coding agents installed on this machine.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.STINTWORK_SKIP_AGENT_DETECTION = "1";
process.env.STINTWORK_AGENT_CACHE = join(mkdtempSync(join(tmpdir(), "stintwork-tests-")), "agents");
