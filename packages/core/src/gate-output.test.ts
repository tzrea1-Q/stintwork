// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { stringify } from "yaml";
import { deriveAttentionItems } from "./attention.js";
import { gateReadiness } from "./gates.js";
import { indexProject } from "./project.js";
import type { StintSummary } from "./stints.js";
import { createMemoryRepoFiles } from "./work-items.js";
import { builtInWorkflows, type GateKind } from "./workflows.js";

const specPath = ".scratch/first/spec.md";
const ticketPath = ".scratch/first/issues/01-first.md";
const ticket = "# First\nStatus: ready-for-agent\nBlocked by: none";

test.each([
  ["", false],
  [" \n\t", false],
  ["A spec", true],
] as const)("GitHub Spec gate requires a nonempty parent body (%j)", (body, ready) => {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      "docs/agents/issue-tracker.md": "# Issue tracker: GitHub",
      ".stintwork/github/a/b/1/workflow.yaml": "workflow: feature\nstage: spec",
    }),
    {
      name: "Remote",
      github: {
        repository: "a/b",
        repositoryId: "R",
        scanned: 1,
        cursor: null,
        complete: true,
        pages: [],
        warnings: [],
        items: [
          {
            id: "I",
            number: 1,
            title: "Parent",
            url: "https://github.com/a/b/issues/1",
            complete: true,
            bound: true,
            detail: { spec: body, tickets: [] },
          },
        ],
      },
    },
  );
  const item = snapshot.workItems[0];
  if (!item.github) throw new Error("Missing GitHub metadata");
  item.github.reviewDigest = "digest";
  item.stages.clarify = { approved: { remoteState: "current" } };
  item.stints = project("spec").item.stints;
  const gate = gateReadiness(item);
  expect(gate.ready).toBe(ready);
  if (!ready) {
    expect(gate.reason?.code).toBe("gate.githubSpecRequired");
    expect(gate.conditions[0].label.code).toBe("gate.githubSpecOutput");
    expect(gateReadiness(project("spec").item).reason?.code).toBe("gate.writeSpec");
  }
  expect(gateReadiness(project("spec", { [specPath]: "# Spec" }).item).ready).toBe(true);
});

test("GitHub tickets gate uses resolved external blockers and requires fresh direct tickets", () => {
  const { item } = project("tickets", { [ticketPath]: ticket });
  item.github = {
    repository: "a/b",
    repositoryId: "R",
    issueId: "I",
    number: 1,
    url: "https://github.com/a/b/issues/1",
    complete: true,
    reviewDigest: "digest",
  };
  item.stages.clarify = { approved: { remoteState: "current" } };
  item.stages.spec = { approved: { remoteState: "current" } };
  item.tickets[0].blockedBy = [99];
  item.tickets[0].blockers = [{ id: "I_99", number: 99, state: "closed" }];
  expect(gateReadiness(item).ready).toBe(true);
  item.tickets[0].blocked = true;
  expect(gateReadiness(item).ready).toBe(false);
  item.tickets[0].blocked = false;
  item.tickets[0].status = "unknown";
  expect(gateReadiness(item).ready).toBe(false);
  item.tickets = [];
  expect(gateReadiness(item)).toMatchObject({
    ready: false,
    reason: { code: "gate.githubTicketsRequired" },
  });
  item.github.stale = true;
  expect(gateReadiness(item).reason?.code).toBe("gate.detailUnavailable");
  const local = project("tickets", { [ticketPath]: ticket }).item;
  local.tickets[0].blockedBy = [99];
  expect(gateReadiness(local).ready).toBe(false);
});

test.each([
  ["ordered sibling and closed external", [11, 99], ["open", "closed"], true, true],
  ["open external", [99], ["open"], true, false],
  ["unknown dependency", [], [], true, false],
  ["partial dependency list", [11, 99], ["open"], true, false],
  ["unknown external state", [99], ["unknown"], true, false],
] as const)("GitHub tickets gate: %s", (_name, numbers, states, blocked, ready) => {
  const { item } = project("tickets", {
    [ticketPath]: ticket,
    ".scratch/first/issues/02-second.md": ticket,
  });
  item.github = {
    repository: "a/b",
    repositoryId: "R",
    issueId: "I",
    number: 1,
    url: "url",
    complete: true,
    reviewDigest: "digest",
  };
  item.stages.clarify = { approved: { remoteState: "current" } };
  item.stages.spec = { approved: { remoteState: "current" } };
  item.tickets[0].number = 11;
  item.tickets[1].number = 12;
  item.tickets[1].blockedBy = [...numbers];
  item.tickets[1].blockers = states.map((state, i) => ({
    id: `I_${numbers[i]}`,
    number: numbers[i],
    state,
  }));
  item.tickets[1].blocked = blocked;
  expect(gateReadiness(item).ready).toBe(ready);
  item.tickets[0].blockedBy = [12];
  item.tickets[0].blockers = [{ id: "I_12", number: 12, state: "open" }];
  item.tickets[0].blocked = true;
  item.tickets[1].blockedBy = [11];
  item.tickets[1].blockers = [{ id: "I_11", number: 11, state: "open" }];
  item.tickets[1].blocked = true;
  expect(gateReadiness(item).ready).toBe(false);
});

function project(stage: string, output: Record<string, string> = {}, workflow = "feature") {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": `workflow: ${workflow}\nstage: ${stage}`,
      ...output,
    }),
    { name: "Fixture" },
  );
  const item = snapshot.workItems[0];
  const stint: StintSummary = {
    id: "stint",
    workItem: "first",
    stage,
    ticket: null,
    agent: "codex",
    status: "finished",
    startedAt: "2026-10-10T10:00:00Z",
    endedAt: "2026-10-10T10:05:00Z",
    checkpointCommit: "head",
    handoff: {
      stint: "stint",
      agent: "codex",
      stoppedAt: "Stage finished",
      unresolved: "None",
      nextStep: "Approve",
    },
  };
  item.stints = [stint];
  return { snapshot, item };
}

test.each([
  ["clarify", "feature"],
  ["diagnose", "bug"],
  ["do", "quick"],
] as const)("manual %s has no file output requirement", (stage, workflow) => {
  const outputs: Record<string, string>[] = [{}, { [specPath]: "", [ticketPath]: "Broken" }];
  for (const output of outputs) {
    const { item } = project(stage, output, workflow);
    expect(gateReadiness(item)).toMatchObject({
      ready: true,
      conditions: expect.arrayContaining([
        {
          id: "output",
          ready: true,
          label: {
            text: "Developer approval; no file output required",
            code: "gate.manualApproval",
          },
          action: { text: "Review the stage and approve when satisfied.", code: "gate.approve" },
        },
      ]),
    });
  }
});

test.each([undefined, "", "No heading", "#   ", "# Spec\n\u0000", "# Spec\n\uFFFD"])(
  "Spec refuses missing or invalid output (%s)",
  (text) => {
    const { item, snapshot } = project("spec", text === undefined ? {} : { [specPath]: text });
    expect(gateReadiness(item)).toMatchObject({
      ready: false,
      reason: expect.objectContaining({ text: expect.stringContaining(specPath) }),
      conditions: [expect.objectContaining({ id: "output", ready: false })],
    });
    expect(deriveAttentionItems(snapshot).some(({ kind }) => kind === "gate-ready")).toBe(false);
  },
);

test("gate output carries typed paths and leaves parser warnings verbatim", () => {
  const { item } = project("spec", { [specPath]: "No heading" });
  const gate = gateReadiness(item);
  expect(gate.conditions[0]).toEqual({
    id: "output",
    label: { text: "spec.md exists and parses", code: "gate.specOutput" },
    ready: false,
    action: {
      text: `Write or edit ${specPath} with a nonempty # heading. Spec has no nonempty # heading`,
      code: "gate.writeSpec",
      params: { path: specPath, warning: "Spec has no nonempty # heading" },
    },
  });
  expect(gate.reason).toEqual(gate.conditions[0].action);
});

test("manual, Tickets and Review gate conditions carry messages alongside English", () => {
  const manual = gateReadiness(project("clarify").item).conditions[0];
  expect(manual).toEqual({
    id: "output",
    ready: true,
    label: { text: "Developer approval; no file output required", code: "gate.manualApproval" },
    action: { text: "Review the stage and approve when satisfied.", code: "gate.approve" },
  });
  const tickets = gateReadiness(project("tickets").item).conditions[0];
  expect(tickets).toEqual({
    id: "output",
    ready: false,
    label: {
      text: "At least one ticket, no ticket warnings, valid dependency order",
      code: "gate.ticketsOutput",
    },
    action: {
      text: "Write or fix .scratch/first/issues/NN-<slug>.md tickets with Status and Blocked by lines and valid dependencies.",
      code: "gate.writeTickets",
      params: { path: ".scratch/first/issues/NN-<slug>.md", warning: "" },
    },
  });
  const review = gateReadiness(project("review").item).conditions;
  expect(
    review.map(
      ({
        label: { text: _label, ...labelMessage },
        action: { text: _action, ...actionMessage },
      }) => ({ labelMessage, actionMessage }),
    ),
  ).toEqual([
    {
      labelMessage: { code: "gate.findingsMissing" },
      actionMessage: { code: "gate.recordFindings" },
    },
    {
      labelMessage: { code: "gate.findingsMissing" },
      actionMessage: { code: "gate.decideFindings" },
    },
    { labelMessage: { code: "gate.checksMissing" }, actionMessage: { code: "gate.runChecks" } },
    {
      labelMessage: { code: "gate.evidenceStale" },
      actionMessage: { code: "gate.refreshEvidence" },
    },
    { labelMessage: { code: "gate.memoryDecided" }, actionMessage: { code: "gate.decideMemory" } },
    {
      labelMessage: { code: "gate.riskyPathsUnavailable" },
      actionMessage: { code: "gate.handleRiskyPaths" },
    },
  ]);
});

test("Spec uses existing parsing rules and scopes warnings to its own spec", () => {
  const { item } = project("spec", {
    [specPath]: "\uFEFF# First\r\n## Outcome\r\nAgreed",
    [ticketPath]: "Broken ticket",
    ".scratch/other/spec.md": "Broken spec",
  });
  expect(item.outputWarnings?.length).toBeGreaterThan(0);
  expect(gateReadiness(item).ready).toBe(true);
  item.spec = null;
  expect(gateReadiness(item).ready).toBe(false);
});

const invalidTicketOutputs: Record<string, string>[] = [
  {},
  { [ticketPath]: "# First\nBlocked by: none" },
  { [ticketPath]: "# First\nStatus: ready-for-agent" },
  { [ticketPath]: "No heading" },
  { [ticketPath]: "# First\n\u0000" },
  { [ticketPath]: ticket, ".scratch/first/issues/bad-name.md": ticket },
  { [ticketPath]: ticket, ".scratch/first/issues/01-duplicate.md": ticket },
  { [ticketPath]: ticket.replace("none", "99") },
  { [ticketPath]: ticket.replace("none", "invalid") },
  { [ticketPath]: ticket.replace("none", "01") },
  {
    [ticketPath]: ticket.replace("none", "02"),
    ".scratch/first/issues/02-second.md": ticket.replace("none", "01"),
  },
];
test.each(invalidTicketOutputs)(
  "Tickets refuses absent output, parser warnings and invalid dependencies (%j)",
  (output) => {
    const { item } = project("tickets", output);
    expect(gateReadiness(item)).toMatchObject({
      ready: false,
      reason: expect.objectContaining({ text: expect.stringContaining(".scratch/first/issues/") }),
      conditions: [expect.objectContaining({ id: "output", ready: false })],
    });
  },
);

test("Tickets accepts unresolved tickets in dependency order, ignoring other output warnings", () => {
  const { item } = project("tickets", {
    [specPath]: "Broken spec",
    [ticketPath]: ticket,
    ".scratch/first/issues/02-second.md": ticket.replace("none", "01"),
    ".scratch/other/issues/01-broken.md": "Broken ticket",
  });
  expect(item.tickets.every(({ resolved }) => !resolved)).toBe(true);
  expect(gateReadiness(item).ready).toBe(true);
  item.tickets.reverse();
  expect(gateReadiness(item).ready).toBe(false);
});

test("Clarify blocks on open, unknown or unreadable memory proposals", () => {
  const { item } = project("clarify");
  expect(gateReadiness(item).ready).toBe(true);
  item.memoryProposals = [
    {
      kind: "memory-proposal",
      id: "proposal",
      workItem: item.slug,
      ticket: null,
      stintId: "stint",
      agent: "codex",
      title: "Memory proposal",
      details: "Decide",
      raisedAt: "2026-10-10T10:05:00Z",
      path: "GLOSSARY.md",
      diff: "diff",
      baseCommit: "base",
      checkpointCommit: "head",
    },
  ];
  expect(gateReadiness(item)).toMatchObject({
    ready: false,
    reason: expect.objectContaining({ text: expect.stringContaining("Accept or reject") }),
  });
  item.memoryProposals = undefined;
  expect(gateReadiness(item).ready).toBe(false);
  item.memoryProposals = [];
  item.memoryProposalError = "Cannot derive memory proposals";
  expect(gateReadiness(item).reason?.text).toBe(item.memoryProposalError);
});

test.each(["manual", "spec", "tickets", "evidence", "merge"] as const)(
  "a custom stage's %s gate kind drives its output condition, not its name or column",
  (kind: GateKind) => {
    const workflow = {
      ...builtInWorkflows.feature,
      id: "custom",
      stages: [
        {
          id: "prepare",
          name: "Prepare",
          column: kind === "manual" ? "spec" : "implement",
          skill: null,
          gate: kind,
        },
        { id: "deliver", name: "Deliver", column: "ship", skill: null, gate: "merge" },
      ],
    };
    for (const withOutput of [false, true]) {
      const { item, snapshot } = project(
        "prepare",
        {
          ".stintwork/workflows/custom.yaml": stringify(workflow),
          ...(withOutput ? { [specPath]: "# Spec", [ticketPath]: ticket } : {}),
        },
        "custom",
      );
      if (withOutput && kind === "evidence") {
        item.stints[0].findings = { commit: "head", findings: [] };
        item.headCommit = "head";
        item.riskyPaths = [];
        item.checkCommands = [];
      }
      expect(gateReadiness(item, snapshot.workflows).ready).toBe(
        kind === "manual" || (kind !== "merge" && withOutput),
      );
    }
  },
);
