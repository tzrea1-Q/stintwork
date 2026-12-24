// SPDX-License-Identifier: Apache-2.0
import {
  createMemoryRepoFiles,
  indexProject,
  type ReviewFinding,
  type Stint,
  summarizeStint,
} from "@stintwork/core";

const sequence = [
  ["clarify", "clarify", "Agree how mixed English and Chinese text should be counted."],
  ["spec", "spec", "Specify the rate for each script and round the combined duration once."],
  ["tickets", "tickets", "Separate token counting from displaying the estimate."],
  ["implement", "count", "Count English words and Han characters independently."],
  ["implement", "display", "Display the rounded estimate next to the article title."],
  ["review", "initial", "Compare the implementation against the empty article examples."],
  ["review", "fix", "Fix #1 by skipping the minimum for empty articles."],
  ["review", "retry", "Recheck #1 against the fix checkpoint."],
  ["review", "independent", "Review punctuation and the article header independently."],
] as const;
const at = (index: number, minute: string) => `2026-12-12T${10 + index}:${minute}:00Z`;
const sha = (index: number) => (index + 1).toString().repeat(40);
const finding: ReviewFinding = {
  id: "initial:1",
  severity: "major",
  axis: "Spec",
  path: "src/estimate.ts",
  line: 18,
  title: "Empty articles still show one minute",
  body: "The minimum is applied before checking the word count. Return zero for an empty article.",
};

export function readingtime() {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/readingtime/spec.md":
        "# Reading time 阅读时长\n\nEstimate mixed Chinese and English articles. Round once.",
      ".scratch/readingtime/workflow.yaml": "workflow: feature\nstage: review\n",
      ".scratch/readingtime/issues/01-count.md":
        "# Count words and characters\nStatus: resolved\nBlocked by: none",
      ".scratch/readingtime/issues/02-display.md":
        "# Display the estimate\nStatus: resolved\nBlocked by: 01",
    }),
    { name: "Articles 原文" },
  );
  const item = snapshot.workItems[0];
  const commit = sha(6);
  const worktree = { path: "/projects/readingtime", branch: "stintwork/readingtime" };
  item.worktreePath = worktree.path;
  item.headCommit = commit;
  for (const i of [0, 1, 2, 4]) {
    item.stages[sequence[i][0]] = {
      approved: {
        by: "Developer",
        at: at(i, "35"),
        commit: sha(i),
        ...(i >= 2 && { ticketCounts: { total: 2, resolved: i === 4 ? 2 : 0 } }),
      },
    };
  }
  const examples = Array.from(
    { length: 24 },
    (_, n) =>
      `Article ${n + 1}: ${n * 100} words and ${n * 150} Han characters. Expected ${n} minutes at 200 words or 300 characters per minute.`,
  ).join("\n");
  const stints = sequence.map(([stage, id, task], i): Stint => {
    const skill =
      id === "fix"
        ? "/implement"
        : (snapshot.workflows.feature.stages.find((s) => s.id === stage)?.skill ?? null);
    return {
      id,
      workItem: item.slug,
      stage,
      worktree,
      agent: "codex",
      ticket: i === 3 || i === 4 ? i - 2 : null,
      status: "finished",
      startedAt: at(i, "00"),
      endedAt: at(i, "30"),
      baseCommit: i >= 7 ? commit : sha(Math.min(i - 1, 4)),
      checkpointCommit: i >= 6 ? commit : sha(Math.min(i, 4)),
      brief: {
        skill,
        pointers: [],
        lastHandoff: null,
        changedPaths: [],
        language: "en",
        prompt: `${skill} readingtime · ${id}\n${task}\nRead AGENTS.md and .scratch/readingtime/spec.md. Check these mixed-script examples:\n${examples}`,
      },
      handoff: {
        stint: id,
        agent: "codex",
        stoppedAt: `${id} · ${task}\n\nCompared the English and Chinese contributions separately before rounding. The examples cover proportional estimates and the zero case.\n\n${examples}`,
        unresolved: "",
        nextStep:
          sequence[i + 1]?.[2] ?? "Decide the remaining finding and investigate the failed check.",
      },
      events: [
        { type: "message", id: "opening", text: task },
        {
          type: "developer_message",
          id: "reply",
          text: `Keep the mixed-script examples for ${id}. 保留原文。`,
        },
        { type: "conversation_state", state: "working", at: at(i, "01") },
        ...Array.from({ length: 24 }, (_, n) => ({
          type: "tool_call" as const,
          toolCallId: `example-${n}`,
          kind: "execute",
          status: "completed" as const,
          command: `node examples.mjs --case ${n + 1}`,
          output: `Example ${n + 1} 原文\n${examples}`,
        })),
        {
          type: "message",
          id: "answer",
          text: `Compared 24 mixed articles for ${id}, including the empty article.`,
        },
        { type: "conversation_state", state: "waiting", at: at(i, "06") },
      ],
    };
  });
  const [initial, fix, retry, independent] = stints.slice(5);
  initial.findings = { commit: sha(4), findings: [finding] };
  fix.kind = "fix";
  fix.findingIds = [finding.id];
  fix.cause = {
    stage: "review",
    commit: sha(4),
    automaticFix: { reviewStintId: initial.id, reportCommit: sha(4), reportDigest: "a".repeat(64) },
  };
  retry.cause = { stage: "review", commit, reReview: { fixStintId: fix.id } };
  retry.findings = {
    commit,
    findings: null,
    error: "stint.findingsRepairFailed",
    rawReply: "### Findings\n\n#1 verified, no structured verdict 原文",
  };
  independent.findings = {
    commit,
    findings: [
      {
        ...finding,
        id: "independent:1",
        line: 32,
        title: "Punctuation counts as a word",
        body: "The standalone em dash in the header raises the estimate. Ignore punctuation-only tokens.",
      },
    ],
  };
  for (const review of [initial, retry, independent]) {
    const text =
      review.findings?.rawReply ??
      review.findings?.findings
        ?.map((f) => `### ${f.title}\n${f.path}:${f.line}\n${f.body}`)
        .join("\n");
    if (!text) throw new Error("Missing original report");
    review.events.push({ type: "message", id: "report", collection: "findings", text });
  }
  item.stints = stints.map(summarizeStint).reverse();
  item.reviewRound = { phase: "waiting", automatic: false, findings: 1 };
  item.reviewDecisions = [];

  const command = { name: "test", command: "pnpm test estimate" };
  const historical = "FAIL estimate: empty article timeout";
  const latest = "FAIL estimate: punctuation counted as a word";
  const output = `Rerun 原文\n${"Article fixture loaded\n".repeat(60)}${latest}`;
  const result = {
    ...command,
    status: "failed" as const,
    commit,
    durationMs: 4200,
    executionId: "11111111-1111-4111-8111-111111111111",
    outputExcerpt: historical,
  };
  item.checkCommands = [command];
  item.reviewChecks = [
    {
      workItem: item.slug,
      id: result.executionId,
      commit,
      fixStintId: fix.id,
      startedAt: at(6, "32"),
      endedAt: at(6, "33"),
      results: [result],
    },
  ];
  item.checks = [
    {
      ...result,
      executionId: "22222222-2222-4222-8222-222222222222",
      outputExcerpt: latest,
      outputLength: output.length,
    },
  ];
  item.latestCheckExecution = {
    id: "22222222-2222-4222-8222-222222222222",
    workItem: item.slug,
    commit,
    startedAt: at(8, "32"),
    endedAt: at(8, "33"),
    results: item.checks,
  };
  const preview = {
    stage: "review",
    nextStage: "ship",
    blockers: [],
    canClose: true,
    proposals: [],
    unresolved: null,
    requirements: [
      {
        id: "findings",
        ready: false,
        label: {
          code: "gate.findingsUndecided",
          text: "1 finding needs your decision",
          params: { count: "1" },
        },
        action: { code: "gate.decideFindings", text: "Decide findings" },
      },
      {
        id: "checks",
        ready: false,
        label: {
          code: "gate.checksFailedNames",
          text: "Checks failed: test",
          params: { names: "test" },
        },
        action: { code: "gate.runChecks", text: "Run checks" },
      },
    ],
  };
  return { snapshot, stints, preview, historical, latest, output };
}
