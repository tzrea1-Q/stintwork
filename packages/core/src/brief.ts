// SPDX-License-Identifier: Apache-2.0

import { type CoreText, coreText } from "./core-text.js";
import type { DeveloperNote } from "./developer-notes.js";
import type { PermissionLevel } from "./permission-levels.js";
import type { StagedWorkItem } from "./stages.js";
import type { RepoFiles, Ticket, WorkItem } from "./work-items.js";
import { builtInWorkflows, type WorkflowDefinitions, type WorkflowStage } from "./workflows.js";

export type BriefPointer = { path: string; reason: CoreText };
export type BriefHandoff = {
  stint: string;
  agent: string;
  stoppedAt: string;
  unresolved: string;
  nextStep: string;
};
export type Language = "en" | "zh-CN";
export function languageInstruction(language: Language = "en") {
  return `Write to the developer in ${language === "zh-CN" ? "Simplified Chinese" : "English"}. Code, identifiers, commit messages and repository documents follow project conventions.`;
}
export const gateOutputInstruction =
  "This approval gate replaces any confirmation in the skill. Write the output now; the developer reads it at the gate and replies with changes.";
export const waitingMessageInstruction =
  "When you wait for the developer, include what they need to decide in your message, such as the full proposed list, not just a count or summary.";
export const stageCloseInstruction = `${waitingMessageInstruction} For a stage with a developer approval gate, the developer closes the stage using Stintwork's approval card. Never tell the developer to click buttons or name Stintwork controls. During a work or reply turn, when you believe the stage's work is done, say so in one sentence and stop. When asked for a handoff, follow the handoff format. Unresolved means questions the developer must answer before the next stage; leave it empty if there are none. Progress notes such as awaiting approval do not belong there.`;
export type Brief = {
  language?: Language;
  questions?: boolean;
  permissionLevel?: PermissionLevel;
  agent?: string;
  warnings?: readonly CoreText[];
  skill: string | null;
  pointers: BriefPointer[];
  lastHandoff: BriefHandoff | null;
  developerNotes?: DeveloperNote[];
  changedPaths: string[];
  checkpointCommit?: string | null;
  prompt: string;
};
export type BriefInput = {
  language?: Language;
  files: RepoFiles;
  workItem: Pick<WorkItem, "slug" | "spec"> & { intent?: string };
  stage: WorkflowStage;
  ticket?: Pick<Ticket, "path"> | null;
  lastHandoff?: BriefHandoff | null;
  developerNotes?: readonly DeveloperNote[];
  changedPaths?: readonly string[];
  checkpointCommit?: string | null;
  ticketWorktree?: { path: string; branch: string };
  retry?: { id: string; status: string; reason?: string; progress?: string };
  ticketHandoffSource?: "Tickets" | "Previous ticket";
  directBlockers?: readonly {
    number: number;
    handoff?: BriefHandoff | null;
    checkpointCommit?: string | null;
  }[];
  reviewRange?: { mergeBase: string; headCommit: string };
  github?: {
    repository: string;
    repositoryId: string;
    parent: { number: number; url: string; id: string };
    ticket?: { number: number; url: string; id: string } | null;
    blockers: readonly number[];
    fetchedAt: string;
    worktreePath?: string;
  };
};

export function formatBlockers(blockers: readonly number[], github: boolean) {
  return blockers
    .map((number) => (github ? `#${number}` : String(number).padStart(2, "0")))
    .join(", ");
}

export function briefAvailability(
  workItem: Pick<StagedWorkItem, "type" | "stage"> &
    Partial<Pick<StagedWorkItem, "workflow" | "merged">> & { github?: { number: number } },
  ticket?:
    | (Pick<Ticket, "resolved" | "blocked" | "blockedBy"> & Partial<Pick<Ticket, "status">>)
    | null,
  workflows: WorkflowDefinitions = builtInWorkflows,
) {
  if (workItem.merged) return coreText({ code: "workItem.shipped" });
  if (workItem.type === "effort" || !workItem.stage) return coreText({ code: "brief.noStage" });
  const stage = workflows[workItem.workflow ?? "feature"]?.stages.find(
    (candidate) => candidate.id === workItem.stage,
  );
  const implementation =
    stage?.column === "implement" ||
    (workItem.workflow === undefined && ["implement", "fix", "do"].includes(workItem.stage));
  if (!ticket || !implementation) {
    return stage?.skill ? null : coreText({ code: "brief.noSkill" });
  }
  if (ticket.resolved) return coreText({ code: "brief.ticketResolved" });
  if (ticket.blocked) {
    const tickets = formatBlockers(ticket.blockedBy, !!workItem.github);
    return coreText({ code: "brief.blockedBy", params: { tickets } });
  }
  if (
    !workItem.github &&
    ticket.status !== undefined &&
    ticket.status.toLowerCase() !== "ready-for-agent"
  )
    return coreText({ code: "brief.ticketNotReady" });
  return null;
}

function formatHandoff(handoff: BriefHandoff, title: string) {
  return `${title} (${handoff.stint}, ${handoff.agent}):\n\n### Where it stopped\n${handoff.stoppedAt}\n\n### What is unresolved\n${handoff.unresolved}\n\n### Suggested next step\n${handoff.nextStep}`;
}

export function compileBrief({
  files,
  workItem,
  stage,
  language = "en",
  ticket = null,
  lastHandoff = null,
  developerNotes = [],
  changedPaths = [],
  checkpointCommit = null,
  ticketWorktree,
  ticketHandoffSource,
  retry,
  directBlockers = [],
  reviewRange,
  github,
}: BriefInput): Brief {
  const checksInstruction =
    stage.gate === "evidence" ||
    (stage.column === "implement" && !["spec", "tickets", "merge"].includes(stage.gate ?? ""))
      ? "- Run the checks that cover your change (tests for changed modules, plus typecheck and lint when fast), and record what you ran. Stintwork runs the configured checks before re-review and at the Review gate; do not run the full test suite unless the ticket asks for it."
      : "- Keep the project checks green.";
  const pointers: BriefPointer[] = [];
  function addPointer(path: string, reason: CoreText) {
    if (files.read(path) !== undefined) pointers.push({ path, reason });
  }
  const conventions = files.read("AGENTS.md") === undefined ? "CLAUDE.md" : "AGENTS.md";
  addPointer(conventions, coreText({ code: "brief.conventions" }));
  addPointer("GLOSSARY.md", coreText({ code: "brief.vocabulary" }));
  for (const path of [...files.list("docs/adr/")].sort()) {
    const text = files.read(path);
    if (text === undefined) continue;
    const title = /^#\s+(.+?)\s*#*\s*$/m.exec(text)?.[1].trim();
    const decisionTitle = title || path.split("/").at(-1) || "";
    pointers.push({
      path,
      reason: coreText({ code: "brief.decision", params: { title: decisionTitle } }),
    });
  }
  if (github) {
    const handoff = lastHandoff ? { ...lastHandoff } : null;
    const changed = [...new Set(changedPaths)].sort();
    const issues = [
      github.parent.number,
      ...(github.ticket ? [github.ticket.number] : []),
      ...github.blockers,
    ];
    const range = reviewRange
      ? `${reviewRange.mergeBase}...${reviewRange.headCommit}`
      : `main...stintwork/${workItem.slug}`;
    const prompt = [
      ...(stage.skill
        ? [
            `${stage.skill} ${stage.gate === "evidence" ? range : (github.ticket?.url ?? github.parent.url)}`,
          ]
        : [github.parent.url]),
      `Repository: github.com/${github.repository} (repository node ID: ${github.repositoryId})`,
      `Parent issue #${github.parent.number}: ${github.parent.url} (node ID: ${github.parent.id})`,
      ...(github.ticket
        ? [
            `Selected ticket #${github.ticket.number}: ${github.ticket.url} (node ID: ${github.ticket.id})`,
          ]
        : []),
      `Snapshot time: ${github.fetchedAt}`,
      [
        "Refetch the issues before work:",
        ...[...new Set(issues)].map(
          (number) => `- gh issue view ${number} -R ${github.repository} --comments`,
        ),
        ...(["spec", "tickets"].includes(stage.gate ?? "") || stage.column === "clarify"
          ? [`- gh api repos/${github.repository}/issues/${github.parent.number}/sub_issues`]
          : []),
      ].join("\n"),
      ["Read first:", ...pointers.map(({ path, reason }) => `- ${path} — ${reason.text}`)].join(
        "\n",
      ),
      ...(stage.gate === "evidence"
        ? [
            `Review diff range: ${range} (merge base to reviewed commit).`,
            ...(reviewRange ? [`Reviewed commit: ${reviewRange.headCommit}`] : []),
            `Review both Standards and Spec${stage.skill ? ` with ${stage.skill}` : ""}. Do not implement fixes or change project files. Findings will be requested after the handoff.`,
          ]
        : []),
      handoff
        ? formatHandoff(handoff, "Last handoff")
        : "Last handoff: none — start from the project conventions and work item scope.",
      ...developerNotes.map(
        (note) =>
          `${note.source === "review" ? "Review" : "Developer"} note (${note.at}):\n${note.text}`,
      ),
      ...(checkpointCommit ? [`Checkpoint commit: ${checkpointCommit}`] : []),
      [
        "Changed since the last handoff:",
        ...(changed.length ? changed.map((path) => `- ${path}`) : ["- none"]),
        "Where the handoff and the files disagree, the files win.",
      ].join("\n"),
      [
        "Working instructions:",
        "- Do not commit secrets (.env files, keys, credentials) or build output; leave them uncommitted and mention them in the handoff.",
        github.worktreePath
          ? `- Work in the worktree at ${github.worktreePath} on branch stintwork/${workItem.slug}.`
          : `- Work in the work item worktree on branch stintwork/${workItem.slug}.`,
        ...(stage.gate === "spec"
          ? [
              "- Ask the developer before publishing the spec to the parent issue.",
              "- Publish the spec to the parent issue body through the configured tracker skill and gh.",
            ]
          : []),
        ...(stage.gate === "tickets"
          ? [
              "- Ask the developer before creating issues.",
              "- Publish tickets as direct sub-issues through the configured tracker skill and gh.",
              "- Native blocked-by relationships are authoritative. Any text must be `Blocked by: #N, #N`, a `## Blocked by` section containing only `#N` lines (or a bare `- #N` list), or exactly `None`, with nothing else in the section.",
            ]
          : []),
        ...(stage.gate === "manual" && stage.column === "clarify"
          ? [
              "- Settle open questions; record agreed terms in GLOSSARY.md and decisions in docs/adr/.",
              "- Do not write the spec or tickets; later stages do.",
            ]
          : []),
        ...(github.ticket && stage.column === "implement"
          ? [
              `- Finish only selected ticket #${github.ticket.number}.`,
              checksInstruction,
              `- Commit referencing the issue (#${github.ticket.number}); do not push.`,
            ]
          : [
              `- Work on the ${stage.name} stage${github.ticket ? ` for ticket #${github.ticket.number}` : ""} only.`,
              checksInstruction,
              "- Leave stage gate approval to the developer.",
              "- Do not push.",
            ]),
        stage.gate === "evidence"
          ? "- Do not change GitHub issues; findings are requested after the handoff."
          : "- Update issue status and comments through the configured tracker skill and gh; Stintwork does not write issues.",
        "- Record only checks actually run, with their results.",
        ...(github.ticket && stage.column === "implement"
          ? ["- Leave gate approval to the developer."]
          : []),
      ].join("\n"),
      ...(stage.questions
        ? [
            "When asking the developer a question, use your structured question tool. Give options and mark one as recommended; do not preselect an answer.",
          ]
        : []),
      stageCloseInstruction,
      languageInstruction(language),
    ].join("\n\n");
    return {
      language,
      ...(stage.questions ? { questions: true } : {}),
      skill: stage.skill,
      pointers,
      lastHandoff: handoff,
      developerNotes: developerNotes.map((note) => ({ ...note })),
      changedPaths: changed,
      checkpointCommit,
      prompt,
    };
  }
  if (workItem.spec) addPointer(workItem.spec.path, coreText({ code: "brief.scope" }));
  if (ticket) addPointer(ticket.path, coreText({ code: "brief.ticketScope" }));
  if (stage.gate === "evidence") {
    for (const path of [...files.list(`.scratch/${workItem.slug}/issues/`)].sort()) {
      if (path.endsWith(".md") && path !== ticket?.path)
        addPointer(path, coreText({ code: "brief.reviewScope" }));
    }
  }

  const changed = [...new Set(changedPaths)].sort();
  const handoff = lastHandoff ? { ...lastHandoff } : null;
  const includeLastHandoff = !directBlockers.length || ticketHandoffSource === "Previous ticket";
  const missing = [!handoff && "handoff", !checkpointCommit && "checkpoint"].filter(Boolean);
  const ticketScoped = ticket && stage.column === "implement";
  const planningOutput =
    stage.gate === "spec" ||
    stage.gate === "tickets" ||
    (stage.gate === "manual" &&
      (stage.column === "clarify" || (stage.column === "implement" && !ticket)));
  const previousProgress = includeLastHandoff
    ? [
        ...(handoff
          ? [formatHandoff(handoff, "Last handoff")]
          : retry
            ? []
            : ["Last handoff: none — start from the project conventions and work item scope."]),
        ...(ticketHandoffSource && missing.length
          ? [`${ticketHandoffSource} ${missing.join(" and ")} unavailable.`]
          : []),
        ...(checkpointCommit ? [`Checkpoint commit: ${checkpointCommit}`] : []),
      ]
    : [];
  const prompt = [
    ...(stage.skill ? [`${stage.skill} ${ticket?.path ?? `.scratch/${workItem.slug}/`}`] : []),
    ...(retry
      ? [
          `Retry this ticket from the previous attempt (${retry.id}, ${retry.status}). Preserve its work.`,
          ...(retry.reason ? [`Reason: ${retry.reason}`] : []),
          ...(retry.progress ? [`Previous progress: ${retry.progress}`] : []),
          ...previousProgress,
        ]
      : []),
    ...(workItem.intent?.trim() ? [`What the developer asked for:\n${workItem.intent}`] : []),
    ...(!ticketScoped
      ? [
          `Work item folder: .scratch/${workItem.slug}/`,
          ...(!workItem.spec ? ["No spec yet."] : []),
        ]
      : []),
    ["Read first:", ...pointers.map(({ path, reason }) => `- ${path} — ${reason.text}`)].join("\n"),
    ...(stage.gate === "evidence"
      ? [
          `Review diff range: ${reviewRange ? `${reviewRange.mergeBase}...${reviewRange.headCommit}` : `main...stintwork/${workItem.slug}`} (merge base to reviewed commit).`,
          ...(reviewRange ? [`Reviewed commit: ${reviewRange.headCommit}`] : []),
          `Review both Standards and Spec${stage.skill ? ` with ${stage.skill}` : ""}. Do not implement fixes or change project files. Findings will be requested after the handoff.`,
        ]
      : []),
    ...(retry ? [] : previousProgress),
    ...directBlockers.map((blocker) => {
      const label = `Blocker ${formatBlockers([blocker.number], false)}`;
      return [
        blocker.handoff
          ? formatHandoff(blocker.handoff, `${label} handoff`)
          : `${label} handoff unavailable.`,
        blocker.checkpointCommit
          ? `Checkpoint commit: ${blocker.checkpointCommit}`
          : `${label} checkpoint unavailable.`,
      ].join("\n");
    }),
    ...developerNotes.map(
      (note) =>
        `${note.source === "review" ? "Review" : "Developer"} note (${note.at}):\n${note.text}`,
    ),
    [
      directBlockers.length && checkpointCommit
        ? `Changed since checkpoint ${checkpointCommit}:`
        : "Changed since the last handoff:",
      ...(changed.length ? changed.map((path) => `- ${path}`) : ["- none"]),
      "Where the handoff and the files disagree, the files win.",
    ].join("\n"),
    [
      "Working instructions:",
      "- Do not commit secrets (.env files, keys, credentials) or build output; leave them uncommitted and mention them in the handoff.",
      ticketWorktree
        ? `- Work and run checks in the ticket worktree at ${ticketWorktree.path} on branch ${ticketWorktree.branch}. Stintwork will merge the ticket. Do not merge it yourself.`
        : ticketScoped
          ? "- Stintwork will assign the ticket branch and working directory at start."
          : `- Work in the work item worktree on its branch, stintwork/${workItem.slug}.`,
      ...(planningOutput
        ? [
            // Only the stage that owns an output is told to write it; a real Clarify stint
            // planned to write the spec when every planning stage got conditional lines.
            ...(stage.gate === "spec"
              ? [`- Write the spec to \`.scratch/${workItem.slug}/spec.md\`.`]
              : stage.gate === "tickets"
                ? [
                    `- Write tickets to \`.scratch/${workItem.slug}/issues/\` as \`NN-<slug>.md\`, numbered from 01 in dependency order, each with \`Status: ready-for-agent\` and a \`Blocked by:\` line.`,
                  ]
                : stage.column === "clarify" && stage.questions
                  ? [
                      "- Settle open questions; record agreed terms in GLOSSARY.md and decisions in docs/adr/.",
                      "- Do not write the spec or tickets; later stages do.",
                    ]
                  : []),
            "- Do not create another work item folder.",
          ]
        : []),
      ...(ticketScoped
        ? [
            `- Finish this ticket only: ${ticket.path}.`,
            checksInstruction,
            "- Set the ticket's Status line to `resolved` when it is done, and append under ## Comments.",
            `- Commit referencing the ticket (${ticket.path}); do not push.`,
          ]
        : [
            `- Work on the ${stage.name} stage${ticket ? ` for ticket ${ticket.path}` : ""} only.`,
            checksInstruction,
            "- Leave stage gate approval to the developer.",
            "- Do not push.",
          ]),
      "- Record only checks actually run, with their results.",
    ].join("\n"),
    ...(stage.questions
      ? [
          "When asking the developer a question, use your structured question tool. Give options and mark one as recommended; do not preselect an answer.",
        ]
      : []),
    ...(["spec", "tickets"].includes(stage.gate ?? "") ? [gateOutputInstruction] : []),
    stageCloseInstruction,
    languageInstruction(language),
  ].join("\n\n");
  return {
    language,
    ...(stage.questions ? { questions: true } : {}),
    skill: stage.skill,
    pointers,
    lastHandoff: handoff,
    developerNotes: developerNotes.map((note) => ({ ...note })),
    changedPaths: changed,
    checkpointCommit,
    prompt,
  };
}

/** Add the scope and recorded decisions to a re-review brief. */
export function reReviewBriefSection(
  branchRange: string,
  sent: readonly { id: string; severity: string; title: string; path: string; line: number }[],
  decided: readonly string[],
): string {
  return `\n\n## Re-review\nReview the fix in this range. The whole branch (${branchRange}) is context only. For each finding sent to the fix, say whether it is fixed:\n${sent.map((finding) => `- ${finding.id} | ${finding.severity} | ${finding.title} | ${finding.path}:${finding.line}`).join("\n") || "- None"}\nReport a new finding only if the fix introduced it, or if it loses data, crashes or blocks the workflow in ordinary use.\n\n## Already decided\nDo not report these again:\n${decided.join("\n") || "- None"}`;
}
