// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { replyDockFixture } from "../../../e2e/reply-dock.fixture";
import { readSnapshot } from "../../useProjectSnapshot";
import { developerRequests } from "./queue";

test.each([false, true])(
  "reply dock fixture passes the wire validator (requirements met: %s)",
  (met) => {
    const { snapshot } = replyDockFixture(met);
    const validated = readSnapshot(JSON.parse(JSON.stringify(snapshot)));
    const requests = developerRequests(validated.workItems[0], validated.workflows);
    const reply = requests.findIndex((request) => request.kind === "reply");
    const gate = requests.findIndex((request) => request.kind === "close-stage");
    expect(reply).toBeGreaterThanOrEqual(0);
    expect(met ? reply > gate : reply < gate).toBe(true);
    expect(requests.some((request) => request.kind === "close-stage")).toBe(true);
  },
);
