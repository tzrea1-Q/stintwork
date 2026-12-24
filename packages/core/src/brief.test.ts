// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import {
  type BriefInput,
  briefAvailability,
  builtInWorkflows,
  compileBrief,
  reReviewBriefSection,
  createMemoryRepoFiles,
  indexProject,
  stageAgent,
  stageCloseInstruction,
} from "./index.js";

test("brief availability keeps English and typed blockers in one message", () => {
  const workItem = { type: "feature" as const, stage: "implement" };
  const ticket = { resolved: false, blocked: true, blockedBy: [1, 12] };
  expect(briefAvailability(workItem, ticket)).toEqual({
    text: "Blocked by ticket 01, 12.",
    code: "brief.blockedBy",
    params: { tickets: "01, 12" },
  });
  expect(briefAvailability(workItem, ticket)?.text ?? null).toBe("Blocked by ticket 01, 12.");
  expect(briefAvailability({ ...workItem, github: { number: 9 } }, ticket)).toMatchObject({
    text: "Blocked by ticket #1, #12.",
    params: { tickets: "#1, #12" },
  });
  expect(briefAvailability(workItem, { ...ticket, resolved: true })).toEqual({
    text: "This ticket is resolved.",
    code: "brief.ticketResolved",
  });
});

test("a shipped work item has no stint brief, even if its stage is edited later", () => {
  expect(
    briefAvailability({
      type: "feature",
      workflow: "feature",
      stage: "review",
      merged: { at: "2026-10-10T10:00:00Z", commit: "a".repeat(40) },
    })?.text ?? null,
  ).toBe("This work item is shipped.");
});

test("Review briefs point at every ticket, exact diff range and /code-review, defaulting to Codex", () => {
  const reviewInput = input({
    ...contents,
    ".scratch/first-stint/issues/01-first.md": "# First\nStatus: resolved\nBlocked by: none",
  });
  const brief = compileBrief({
    ...reviewInput,
    stage: builtInWorkflows.feature.stages[4],
    ticket: null,
    reviewRange: { mergeBase: "base", headCommit: "reviewed" },
  });
  expect(brief.skill).toBe("/code-review");
  expect(brief.prompt).toContain("/code-review .scratch/first-stint/");
  expect(brief.prompt).toContain("Review diff range: base...reviewed");
  expect(brief.prompt).toContain("Reviewed commit: reviewed");
  expect(brief.prompt).toContain("Do not implement fixes");
  expect(brief.pointers.map((pointer) => pointer.path)).toEqual(
    expect.arrayContaining([specPath, ticketPath, ".scratch/first-stint/issues/01-first.md"]),
  );
  for (const workflow of ["feature", "bug", "quick"] as const)
    expect(
      stageAgent({ workflow, stages: {} }, "review", [{ id: "claude" }, { id: "codex" }]),
    ).toBe("codex");
  expect(
    stageAgent({ workflow: "feature", stages: { review: { agent: "claude" } } }, "review", [
      { id: "codex" },
      { id: "claude" },
    ]),
  ).toBe("claude");
});

test("every workflow stage's brief warns agents not to commit secrets or build output", () => {
  for (const workflow of Object.values(builtInWorkflows)) {
    for (const stage of workflow.stages.filter((entry) => entry.gate !== "merge")) {
      const brief = compileBrief({ ...input(), stage });
      expect(brief.prompt).toContain(
        "Do not commit secrets (.env files, keys, credentials) or build output; leave them uncommitted and mention them in the handoff.",
      );
    }
  }
});

const ticketPath = ".scratch/first-stint/issues/02-brief-preview.md";
const specPath = ".scratch/first-stint/spec.md";
const contents = {
  "AGENTS.md": "Project conventions",
  "CLAUDE.md": "Fallback conventions",
  "GLOSSARY.md": "Project terms",
  "docs/adr/0002-agents.md": "# Agents use ACP\n\nA decision.",
  "docs/adr/0001-files.md": "# Files are the source of truth\n\nA decision.",
  [specPath]: "# The first stint",
  [ticketPath]: "# 02 — Brief preview\nStatus: ready-for-agent\nBlocked by: none",
};

function input(files: Record<string, string> = contents): BriefInput {
  const repoFiles = createMemoryRepoFiles(files);
  const workItem = indexProject(repoFiles, { name: "Stintwork" }).workItems[0];
  return {
    files: repoFiles,
    workItem,
    stage: builtInWorkflows.feature.stages[3],
    ticket: workItem.tickets[0],
  };
}

test("GitHub ticket brief uses issue identities and read-only explicit-repository commands", () => {
  const github = {
    repository: "owner/repo",
    repositoryId: "R_1",
    parent: { number: 7, url: "https://github.com/owner/repo/issues/7", id: "I_7" },
    ticket: { number: 8, url: "https://github.com/owner/repo/issues/8", id: "I_8" },
    blockers: [9, 10],
    fetchedAt: "2026-10-28T12:00:00Z",
  };
  const brief = compileBrief({
    ...input(),
    workItem: { slug: "github-7", spec: null },
    github: { ...github, worktreePath: "/tmp/worktree" },
  });
  expect(brief.prompt).toContain(
    "- Work in the worktree at /tmp/worktree on branch stintwork/github-7.",
  );
  expect(brief.prompt).toContain("- Update issue status and comments");
  expect(brief.prompt.startsWith(`/implement ${github.ticket.url}\n`)).toBe(true);
  expect(brief.prompt).toContain(
    "Working instructions:\n- Do not commit secrets (.env files, keys, credentials) or build output; leave them uncommitted and mention them in the handoff.",
  );
  expect(brief.prompt).toContain("- Run the checks that cover your change");
  expect(brief.prompt).toContain("- Finish only selected ticket #8.");
  expect(brief.prompt).toContain("- Commit referencing the issue (#8); do not push.");
  for (const expected of [
    "github.com/owner/repo",
    "R_1",
    "I_7",
    "I_8",
    github.parent.url,
    github.ticket.url,
    github.fetchedAt,
    "stintwork/github-7",
    ...[7, 8, 9, 10].map((number) => `gh issue view ${number} -R owner/repo --comments`),
  ])
    expect(brief.prompt).toContain(expected);
  for (const forbidden of [".scratch", "Status", "Brief preview", "The first stint"])
    expect(brief.prompt).not.toContain(forbidden);
});

test("GitHub briefs preserve paths supplied in handoffs, notes, changes and worktrees", () => {
  const path = ".scratch/notes/x.md";
  const brief = compileBrief({
    ...input(),
    stage: builtInWorkflows.feature.stages[4],
    lastHandoff: { stint: "s", agent: "codex", stoppedAt: path, unresolved: path, nextStep: path },
    developerNotes: [{ id: "note", at: "2026-10-28", text: path }],
    changedPaths: [path],
    github: {
      repository: "owner/repo",
      repositoryId: "R_1",
      parent: { number: 7, url: "https://github.com/owner/repo/issues/7", id: "I_7" },
      blockers: [],
      fetchedAt: "2026-10-28",
      worktreePath: "/tmp/.scratch/project",
    },
  });
  expect(brief.prompt.match(/\.scratch\/notes\/x\.md/g)).toHaveLength(5);
  expect(brief.prompt).toContain("/tmp/.scratch/project");
  expect(brief.prompt).toContain(stageCloseInstruction);
  expect(brief.pointers.map((pointer) => pointer.path)).not.toContain(specPath);
  expect(brief.pointers.map((pointer) => pointer.path)).not.toContain(ticketPath);
});

test("GitHub review and planning briefs respect stage ownership", () => {
  const github = {
    repository: "owner/repo",
    repositoryId: "R_1",
    parent: { number: 7, url: "https://github.com/owner/repo/issues/7", id: "I_7" },
    blockers: [],
    fetchedAt: "2026-10-28T12:00:00Z",
  };
  const base = { ...input(), workItem: { slug: "github-7", spec: null }, ticket: null, github };
  const review = compileBrief({
    ...base,
    stage: builtInWorkflows.feature.stages[4],
    reviewRange: { mergeBase: "base", headCommit: "reviewed" },
  }).prompt;
  expect(review.startsWith("/code-review base...reviewed\n")).toBe(true);
  expect(review).toContain("Review diff range: base...reviewed");
  expect(review).toContain("Reviewed commit: reviewed");
  expect(review).toContain(
    "Do not implement fixes or change project files. Findings will be requested after the handoff.",
  );
  expect(review).not.toContain(`/code-review ${github.parent.url}`);
  expect(review).not.toContain("Update issue status");
  expect(review).toContain(
    "- Do not change GitHub issues; findings are requested after the handoff.",
  );

  for (const stage of builtInWorkflows.feature.stages.filter(
    (entry) => entry.gate === "spec" || entry.gate === "tickets",
  )) {
    const prompt = compileBrief({ ...base, stage }).prompt;
    expect(prompt).not.toContain("This approval gate replaces any confirmation in the skill");
    if (stage.gate === "tickets")
      expect(prompt).toContain("Ask the developer before creating issues");
    else expect(prompt).toContain("Ask the developer before publishing the spec");
  }

  const ticketReview = compileBrief({
    ...base,
    stage: builtInWorkflows.feature.stages[4],
    github: {
      ...github,
      ticket: { number: 8, url: "https://github.com/owner/repo/issues/8", id: "I_8" },
    },
  }).prompt;
  expect(ticketReview).not.toContain("Finish only");
  expect(ticketReview).not.toContain("Commit referencing");
  expect(ticketReview).toContain("Do not implement fixes or change project files.");
  expect(ticketReview).toContain("- Work on the Review stage for ticket #8 only.");
  expect(ticketReview).toContain("- Leave stage gate approval to the developer.");
  expect(ticketReview).toContain("- Do not push.");

  for (const stage of [builtInWorkflows.feature.stages[0], builtInWorkflows.bug.stages[0]]) {
    const prompt = compileBrief({ ...base, stage }).prompt;
    expect(prompt).toContain(
      "Working instructions:\n- Do not commit secrets (.env files, keys, credentials) or build output; leave them uncommitted and mention them in the handoff.",
    );
    expect(prompt).toContain("- Keep the project checks green.");
    expect(prompt.toLowerCase()).not.toContain("publish");
    expect(prompt).toContain(
      "Settle open questions; record agreed terms in GLOSSARY.md and decisions in docs/adr/.",
    );
    expect(prompt).toContain("Do not write the spec or tickets");
  }
  const spec = compileBrief({ ...base, stage: builtInWorkflows.feature.stages[1] }).prompt;
  const tickets = compileBrief({ ...base, stage: builtInWorkflows.feature.stages[2] }).prompt;
  expect(spec).toContain("Publish the spec to the parent issue body");
  expect(spec).not.toContain("Publish tickets");
  expect(tickets).toContain("Publish tickets as direct sub-issues");
  expect(tickets).toContain("Native blocked-by relationships are authoritative.");
  expect(
    compileBrief({ ...input(), stage: builtInWorkflows.feature.stages[2], ticket: null }).prompt,
  ).not.toContain("Native blocked-by relationships are authoritative.");
  expect(tickets).not.toContain("Publish the spec");
});

test("GitHub tickets gate publishes direct sub-issues through the configured skill", () => {
  const brief = compileBrief({
    ...input(),
    workItem: { slug: "github-7", spec: null },
    ticket: null,
    stage: builtInWorkflows.feature.stages[2],
    github: {
      repository: "owner/repo",
      repositoryId: "R_1",
      parent: { number: 7, url: "https://github.com/owner/repo/issues/7", id: "I_7" },
      blockers: [],
      fetchedAt: "2026-10-28T12:00:00Z",
    },
  });
  expect(brief.prompt).toContain(
    "Publish tickets as direct sub-issues through the configured tracker skill and gh",
  );
  expect(brief.prompt).toContain("gh api repos/owner/repo/issues/7/sub_issues");
  expect(brief.prompt).not.toContain(".scratch");
});

test("compiles real file pointers with reasons and the validated prompt order", () => {
  const brief = compileBrief(input());
  expect(brief.skill).toBe("/implement");
  expect(brief.pointers).toEqual([
    {
      path: "AGENTS.md",
      reason: { text: "Project conventions and agent instructions", code: "brief.conventions" },
    },
    {
      path: "GLOSSARY.md",
      reason: {
        text: "Project vocabulary; use its terms in code and UI copy",
        code: "brief.vocabulary",
      },
    },
    {
      path: "docs/adr/0001-files.md",
      reason: {
        text: "Decision record: Files are the source of truth",
        code: "brief.decision",
        params: { title: "Files are the source of truth" },
      },
    },
    {
      path: "docs/adr/0002-agents.md",
      reason: {
        text: "Decision record: Agents use ACP",
        code: "brief.decision",
        params: { title: "Agents use ACP" },
      },
    },
    {
      path: specPath,
      reason: { text: "Work item scope and acceptance criteria", code: "brief.scope" },
    },
    {
      path: ticketPath,
      reason: {
        text: "This ticket's scope, status, blockers and comments",
        code: "brief.ticketScope",
      },
    },
  ]);
  expect(brief.prompt).toBe(
    `/implement ${ticketPath}\n\nRead first:\n` +
      brief.pointers.map(({ path, reason }) => `- ${path} — ${reason.text}`).join("\n") +
      "\n\nLast handoff: none — start from the project conventions and work item scope." +
      "\n\nChanged since the last handoff:\n- none\nWhere the handoff and the files disagree, the files win." +
      "\n\nWorking instructions:" +
      "\n- Do not commit secrets (.env files, keys, credentials) or build output; leave them uncommitted and mention them in the handoff." +
      "\n- Stintwork will assign the ticket branch and working directory at start." +
      `\n- Finish this ticket only: ${ticketPath}.` +
      "\n- Run the checks that cover your change (tests for changed modules, plus typecheck and lint when fast), and record what you ran. Stintwork runs the configured checks before re-review and at the Review gate; do not run the full test suite unless the ticket asks for it." +
      "\n- Set the ticket's Status line to `resolved` when it is done, and append under ## Comments." +
      `\n- Commit referencing the ticket (${ticketPath}); do not push.` +
      "\n- Record only checks actually run, with their results." +
      `\n\n${stageCloseInstruction}` +
      "\n\nWrite to the developer in English. Code, identifiers, commit messages and repository documents follow project conventions.",
  );
  expect(brief.lastHandoff).toBeNull();
  expect(brief.changedPaths).toEqual([]);
  expect(compileBrief(input())).toEqual(brief);
});

test("includes only existing pointers and uses CLAUDE.md only without AGENTS.md", () => {
  const { "AGENTS.md": _agents, "GLOSSARY.md": _glossary, ...fallback } = contents;
  const brief = compileBrief(input(fallback));
  expect(brief.pointers.map((pointer) => pointer.path)).toEqual([
    "CLAUDE.md",
    "docs/adr/0001-files.md",
    "docs/adr/0002-agents.md",
    specPath,
    ticketPath,
  ]);
  const original = input();
  const missing = compileBrief({ ...original, files: createMemoryRepoFiles({}) });
  expect(missing.pointers).toEqual([]);
  expect(compileBrief(input({ ...contents, "AGENTS.md": "" })).pointers[0].path).toBe("AGENTS.md");
});

test("renders the last handoff and changed paths without letting stale advice override files", () => {
  const lastHandoff = {
    stint: "stint-001",
    agent: "Codex",
    stoppedAt: "The compiler is ready.",
    unresolved: "The sheet needs tests.",
    nextStep: "Build the sheet.",
  };
  const changedPaths = [ticketPath, specPath, ticketPath];
  const brief = compileBrief({ ...input(), lastHandoff, changedPaths });
  expect(brief.lastHandoff).toEqual(lastHandoff);
  expect(brief.prompt).toContain(
    "Last handoff (stint-001, Codex):\n\n### Where it stopped\nThe compiler is ready.\n\n### What is unresolved\nThe sheet needs tests.\n\n### Suggested next step\nBuild the sheet.",
  );
  expect(brief.prompt).toContain(
    `Changed since the last handoff:\n- ${ticketPath}\n- ${specPath}\nWhere the handoff and the files disagree, the files win.`,
  );
  const headings = [
    "/implement",
    "Read first:",
    "Last handoff (",
    "Changed since the last handoff:",
    "Working instructions:",
  ].map((heading) => brief.prompt.indexOf(heading));
  expect(headings).toEqual([...headings].sort((left, right) => left - right));
  lastHandoff.nextStep = "Changed later";
  changedPaths.push("later.md");
  expect(brief.lastHandoff?.nextStep).toBe("Build the sheet.");
  expect(brief.changedPaths).not.toContain("later.md");
});

test("resume briefs carry the checkpoint even when the last stint gave no handoff", () => {
  const brief = compileBrief({
    ...input(),
    checkpointCommit: "checkpoint",
    changedPaths: [specPath],
  });
  expect(brief.checkpointCommit).toBe("checkpoint");
  expect(brief.prompt).toContain("Checkpoint commit: checkpoint");
  expect(brief.lastHandoff).toBeNull();
  expect(brief.changedPaths).toEqual([specPath]);
});

test("every built-in stage declares its skill, with no invocation for Ship", () => {
  const skills = {
    clarify: "/grill-with-docs",
    spec: "/to-spec",
    tickets: "/to-tickets",
    implement: "/implement",
    review: "/code-review",
    ship: null,
    diagnose: "/diagnosing-bugs",
    fix: "/tdd",
    do: "/implement",
  };
  for (const workflow of Object.values(builtInWorkflows)) {
    for (const stage of workflow.stages) {
      expect(stage.skill).toBe(skills[stage.id]);
      const brief = compileBrief({ ...input(), stage });
      if (stage.skill) expect(brief.prompt.split("\n")[0]).toBe(`${stage.skill} ${ticketPath}`);
      else expect(brief.prompt).not.toMatch(/^\//);
    }
  }
});

test.each(["first-stint", "another-item"])(
  "Do briefs implement %s from intent without a spec or tickets",
  (slug) => {
    const files = createMemoryRepoFiles({
      "AGENTS.md": "Project conventions",
      [`.scratch/${slug}/workflow.yaml`]:
        "workflow: quick\nstage: do\nintent: Change the greeting to Hello.\n",
    });
    const workItem = indexProject(files, { name: "Test" }).workItems[0];
    expect(workItem).toMatchObject({ spec: null, tickets: [] });
    expect(briefAvailability(workItem)?.text ?? null).toBeNull();
    const brief = compileBrief({ files, workItem, stage: builtInWorkflows.quick.stages[0] });
    expect(brief.skill).toBe("/implement");
    expect(brief.prompt.split("\n")[0]).toBe(`/implement .scratch/${slug}/`);
    expect(brief.prompt).toContain("What the developer asked for:\nChange the greeting to Hello.");
    expect(brief.prompt).toContain("No spec yet.");
    expect(brief.pointers).toEqual([
      {
        path: "AGENTS.md",
        reason: { text: "Project conventions and agent instructions", code: "brief.conventions" },
      },
    ]);
    expect(brief.prompt).toContain(
      `Work in the work item worktree on its branch, stintwork/${slug}.`,
    );
    expect(brief.prompt).toContain("Work on the Do stage only.");
    expect(brief.prompt).toContain("Leave stage gate approval to the developer.");
    expect(brief.prompt).toContain("Do not create another work item folder.");
    expect(brief.prompt).toContain("Do not push.");
    for (const instruction of [
      "Write the spec to",
      "Write tickets to",
      "Finish this ticket only",
      "Set the ticket's Status",
    ])
      expect(brief.prompt).not.toContain(instruction);
  },
);

test("Do still compiles a ticket-scoped brief when a ticket is selected", () => {
  const brief = compileBrief({ ...input(), stage: builtInWorkflows.quick.stages[0] });
  expect(brief.skill).toBe("/implement");
  expect(brief.prompt.split("\n")[0]).toBe(`/implement ${ticketPath}`);
  expect(brief.prompt).toContain(`Finish this ticket only: ${ticketPath}.`);
  expect(brief.prompt).toContain("Set the ticket's Status line to `resolved`");
  expect(brief.prompt).toContain(`Commit referencing the ticket (${ticketPath}); do not push.`);
});

test.each([
  builtInWorkflows.feature.stages[0],
  builtInWorkflows.feature.stages[1],
  builtInWorkflows.feature.stages[2],
  builtInWorkflows.bug.stages[0],
  builtInWorkflows.quick.stages[0],
])("$name briefs constrain planning output to the existing work item", (stage) => {
  for (const slug of ["first-stint", "another-item"]) {
    const brief = compileBrief({
      ...input(),
      workItem: { slug, spec: null },
      stage,
      ticket: null,
    });
    const specLine = `\n- Write the spec to \`.scratch/${slug}/spec.md\`.`;
    const ticketsLine = `\n- Write tickets to \`.scratch/${slug}/issues/\` as \`NN-<slug>.md\`, numbered from 01 in dependency order, each with \`Status: ready-for-agent\` and a \`Blocked by:\` line.`;
    expect(brief.prompt).toContain("Do not create another work item folder.");
    // Only the stage that owns an output is told to write it.
    if (stage.gate === "spec") expect(brief.prompt).toContain(specLine);
    else expect(brief.prompt).not.toContain("Write the spec to");
    if (stage.gate === "tickets") expect(brief.prompt).toContain(ticketsLine);
    else expect(brief.prompt).not.toContain("Write tickets to");
    if (stage.id === "clarify")
      expect(brief.prompt).toContain("Do not write the spec or tickets; later stages do.");
    expect(brief.prompt).not.toContain("If this stage produces");
  }
});

test("custom stage IDs retain planning instructions from workflow semantics", () => {
  const clarify = compileBrief({
    ...input(),
    stage: {
      id: "triage",
      name: "Triage",
      column: "clarify",
      skill: "/grill-with-docs",
      gate: "manual",
      questions: true,
    },
    ticket: null,
  });
  expect(clarify.prompt).toContain("Do not write the spec or tickets; later stages do.");
  const build = compileBrief({
    ...input(),
    stage: { id: "build", name: "Build", column: "implement", skill: "/implement", gate: "manual" },
    ticket: null,
  });
  expect(build.prompt).toContain("Do not create another work item folder.");
});

test.each(["spec", "tickets"] as const)(
  "custom %s gates keep output instructions when their stage name and column change",
  (gate) => {
    const brief = compileBrief({
      ...input(),
      stage: { id: "draft", name: "Draft", column: "implement", skill: "/draft", gate },
      ticket: null,
    });
    expect(brief.prompt).toContain(
      gate === "spec"
        ? `\n- Write the spec to \`${specPath}\``
        : "\n- Write tickets to `.scratch/first-stint/issues/`",
    );
    expect(brief.prompt).toContain("Do not create another work item folder.");
  },
);

test.each(["evidence", "merge"] as const)(
  "custom %s gates never receive planning-write instructions, even in the Clarify column",
  (gate) => {
    const brief = compileBrief({
      ...input(),
      stage: { id: "do", name: "Check", column: "clarify", skill: null, gate },
      ticket: null,
    });
    expect(brief.prompt).not.toContain("Write the spec to");
    expect(brief.prompt).not.toContain("Write tickets to");
  },
);

test("implementation tickets must be unblocked and unresolved; skill stages can use tickets", () => {
  const ticket = { resolved: false, blocked: false, blockedBy: [] };
  for (const stage of ["implement", "fix", "do"] as const) {
    expect(briefAvailability({ type: "feature", stage }, ticket)?.text ?? null).toBeNull();
  }
  expect(
    briefAvailability({ type: "feature", stage: "implement" }, { ...ticket, resolved: true })
      ?.text ?? null,
  ).toBe("This ticket is resolved.");
  expect(
    briefAvailability(
      { type: "feature", stage: "implement" },
      { ...ticket, blocked: true, blockedBy: [1, 3] },
    )?.text ?? null,
  ).toBe("Blocked by ticket 01, 03.");
  for (const stage of ["clarify", "spec", "tickets", "review"] as const)
    expect(briefAvailability({ type: "feature", stage }, ticket)?.text ?? null).toBeNull();
  expect(
    briefAvailability({ type: "feature", stage: "ship" }, ticket)?.text ?? null,
  ).not.toBeNull();
  expect(
    briefAvailability({ type: "feature", stage: undefined }, ticket)?.text ?? null,
  ).not.toBeNull();
  expect(
    briefAvailability({ type: "feature", workflow: "bug", stage: "diagnose" }, ticket)?.text ??
      null,
  ).toBeNull();
  expect(
    briefAvailability({ type: "effort", stage: undefined }, ticket)?.text ?? null,
  ).not.toBeNull();
});

test("question stages request structured choices without preselecting", () => {
  const clarify = builtInWorkflows.feature.stages[0];
  expect(clarify.questions).toBe(true);
  const local = compileBrief({ ...input(), stage: clarify });
  const github = compileBrief({
    ...input(),
    stage: clarify,
    github: {
      repository: "owner/repo",
      repositoryId: "R_1",
      parent: { number: 7, url: "https://github.com/owner/repo/issues/7", id: "I_7" },
      blockers: [],
      fetchedAt: "2026-12-02T00:00:00Z",
    },
  });
  for (const brief of [local, github]) {
    expect(brief.questions).toBe(true);
    expect(brief.prompt).toContain("use your structured question tool");
    expect(brief.prompt).toContain("mark one as recommended; do not preselect an answer");
  }
  expect(compileBrief(input()).questions).toBeUndefined();
});

test("local spec and tickets briefs replace skill confirmation", () => {
  for (const gate of ["spec", "tickets"] as const) {
    const stage = builtInWorkflows.feature.stages.find((entry) => entry.gate === gate);
    if (!stage) throw new Error(`Missing ${gate} stage`);
    const prompt = compileBrief({ ...input(), stage, ticket: null }).prompt;
    expect(prompt).toContain("This approval gate replaces any confirmation in the skill");
    expect(prompt).toContain("include what they need to decide in your message");
  }
  expect(compileBrief(input()).prompt).not.toContain(
    "This approval gate replaces any confirmation in the skill",
  );
});

test("re-review identifies the fix, its findings and prior decisions", () => {
  const section = reReviewBriefSection(
    "base..head",
    [{ id: "r:1", severity: "major", title: "Missing limit", path: "src/a.ts", line: 4 }],
    [
      "- Accepted risk: Known tradeoff",
      "- Resolved defect: Fixed separately",
      "- Polish: Follow-up after re-review",
    ],
  );
  expect(section).toContain("base..head) is context only");
  expect(section).toContain("r:1 | major | Missing limit | src/a.ts:4");
  expect(section).toContain("whether it is fixed");
  expect(section).toContain("if the fix introduced it");
  expect(section).toContain("loses data, crashes or blocks the workflow in ordinary use");
  expect(section).toContain("Do not report these again");
  expect(section).toContain("Accepted risk: Known tradeoff");
  expect(section).toContain("Resolved defect: Fixed separately");
  expect(section).toContain("Polish: Follow-up after re-review");
});
