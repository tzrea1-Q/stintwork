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
    expect(requests.some((request) => request.kind === "reply")).toBe(!met);
    expect(requests.some((request) => request.kind === "close-stage")).toBe(true);
  },
);
