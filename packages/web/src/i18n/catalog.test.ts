// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { coreText, coreTextFields } from "@stintwork/core";
import { renderCoreText } from "./language";
import { en } from "./en";
import { joinChinese, zhCN } from "./zh-CN";

test("parallel ticket warnings translate the instructions and preserve the diagnostic", () => {
  const detail = "Error: /projects/工程/ticket-01";
  for (const [message, expected] of [
    [
      coreText({ code: "server.ticketRecoveryBlocked", params: { slug: "first", detail } }),
      "请先检查记录的工作树和日志",
    ],
    [coreText({ code: "server.ticketMergeFailed", params: { detail } }), "无法验证工单合并结果"],
    [coreText({ code: "server.ticketStartFailed", params: { detail } }), "无法启动符合条件的工单"],
  ] as const) {
    const warning = coreTextFields("message", message);
    expect(renderCoreText(warning.messageMessage, warning.message, en)).toBe(message.text);
    const translated = renderCoreText(warning.messageMessage, warning.message, zhCN);
    expect(translated).toContain(expected);
    expect(translated).toContain(detail);
  }
});

test("known ticket recovery reasons use the selected language", () => {
  const message = coreText({
    code: "server.ticketRecoveryKnown",
    params: {
      slug: "first",
      reason: "unconfirmed-recorded-merge",
      detail: "Cannot confirm the recorded merge of ticket 7 in /work",
      arg0: "7",
      arg1: "/work",
    },
  });
  expect(renderCoreText(message, message.text, en)).toContain("recorded merge of ticket 7");
  const translated = renderCoreText(message, message.text, zhCN);
  expect(translated).toContain("工单 7");
  expect(translated).toContain("/work");
  expect(translated).not.toContain("Cannot confirm");
});

const unchanged = new Set([
  "Stintwork",
  "Claude Code",
  "Codex",
  "Grok Build",
  "Stint",
  "Agent",
  "English",
  "简体中文",
]);
const samples: Record<string, unknown[][]> = {
  "conversation.closeStage.failedCheckSummary": [[2, "Test, Lint"]],
  "conversation.closeStage.checksAlsoFailed": [["Test"]],
  "conversation.closeStage.failedSummary": [[1, 5, "test"]],
  "conversation.closeStage.notRunCount": [[4]],
  "conversation.closeStage.failedEffect": [[0], [2]],
  "review.checks.commandMissing": [["pnpm"]],
  "review.checks.linePassed": [[2, 5]],
  "review.checks.lineCancelled": [[3]],
  "review.checks.lineFailed": [[1]],
  "review.checks.lineNotRun": [[1]],
  "review.checks.lineRunning": [[2, 5, "test"]],
  "review.checks.lineRetrying": [[2, 5, "test"]],
  "review.checks.linePassedOnRetry": [[1]],
  "review.ship.conflictRemainingCount": [[2]],
  "review.ship.resolveConflicts": [["Codex"]],
  "review.ship.conflictExplanation": [["main"]],
  "review.ship.conflictContinue": [["Codex"]],
  "review.ship.conflictTimeline": [["main", "abc123", 2]],
  "conversation.reviewRound.resolvingConflicts": [[2, "main", "Codex"]],
  "conversation.permissionPanelTitle": [["Codex"]],
  "conversation.permissionOutside": [["/tmp"]],
  "conversation.visit.created": [[1], [2]],
  "conversation.visit.resolved": [
    [1, 1],
    [2, 2],
  ],
  "conversation.visit.stints": [[1], [2]],
  "review.findings.sendBack": [["Finding"]],
  "review.findings.fixOnly": [["Finding"]],
  "review.findings.findingDetails": [["Finding"]],
  "review.findings.sendAll": [[7, "Codex"]],
  "review.findings.sendSelected": [[2, "Codex"]],
  "review.findings.acceptCount": [[1], [3]],
  "review.findings.approvalWarning": [
    [1, 0],
    [0, 1],
    [2, 2],
  ],
  "review.findings.selectedCount": [[1, 2]],
  "review.findings.limitCount": [[1], [2]],
  "review.findings.sendRecommendation": [
    ["Codex", 1],
    ["Codex", 2],
  ],
  "review.findings.followUps": [[3]],
  "review.findings.earlier": [[3, 1]],
  "review.findings.fixOpen": [[1, 5]],
  "review.findings.reviewFound": [[5]],
  "review.findings.fixResult": [[3, 4, 1]],
  "review.checks.exited": [["7"]],
  "review.checks.fullOutput": [["Test"]],
  "conversation.gateOutput.blockedBy": [["01"], ["01, 02"]],
  "conversation.gateOutput.summary": [[12, 3]],
  "conversation.closeStage.decisions": [
    [1, 1],
    [2, 0],
  ],
  "conversation.closeStage.approveAll": [["Ship"]],
  "conversation.closeStage.acceptsRemaining": [
    [1, 0],
    [0, 1],
    [11, 2],
  ],
  "conversation.closeStage.approvalBlocked": [["Finding"]],
  "conversation.closeStage.metConditions": [[1], [2]],
  "coreText.gate.findingsUndecided": [[{ count: "1" }], [{ count: "2" }]],
  "coreText.gate.checksFailedNames": [[{ names: "Test" }]],
  "coreText.gate.checksFailedTests": [
    [{ name: "Test", count: "1" }],
    [{ name: "Test", count: "12" }],
  ],
  "coreText.gate.memoryPending": [[{ count: "1" }], [{ count: "2" }]],
  "coreText.gate.riskyPathsPending": [[{ count: "1" }], [{ count: "2" }]],
  "coreText.git.worktreeRestoreRequired": [[{ path: "/tmp/tree" }]],
  "coreText.git.worktreePathOccupied": [[{ path: "/tmp/tree" }]],
  "coreText.git.worktreeLocked": [[{ path: "/tmp/tree" }]],
  "coreText.git.worktreeCheckedOut": [[{ path: "/tmp/tree" }]],
  "coreText.git.worktreeBranchMissing": [[{ path: "/tmp/tree" }]],
  "conversation.missingWorktree.details": [
    ["stintwork/first", 1, 1],
    ["stintwork/first", 0, 0],
  ],
  "coreText.git.mergeUnresolved": [[{ paths: "src/first.ts, src/second.ts" }]],
  "conversation.nextStart.findingCount": [[1], [3]],
  "conversation.replyWaiting": [["Codex"]],
  "conversation.reviewRound.title": [[1], [2]],
  "conversation.reviewRound.reference": [[1, 2]],
  "conversation.reviewRound.reviewing": [["Codex"]],
  "conversation.reviewRound.fixingManual": [
    [1, "Codex"],
    [3, "Codex"],
  ],
  "conversation.reviewRound.fixing": [
    [1, "Codex"],
    [3, "Codex"],
  ],
  "conversation.reviewRound.reReviewing": [["Claude"]],
  "planning.create.start": [["Clarify", "Codex"]],
  "timeline.tasks": [[1, 3]],
  "timeline.diffStats": [[2, 1]],
  "timeline.readingFile": [["src/index.ts"]],
  "timeline.readFile": [["src/index.ts"]],
  "timeline.elapsedSeconds": [[59]],
  "timeline.elapsedMinutes": [[1, "01"]],
  "timeline.elapsedHours": [[1, "00"]],
  "timeline.runningCommand": [["npm"]],
  "timeline.showRunSteps": [[1], [20]],
  "timeline.workingFor": [["1 min 14 s"]],
  "stints.stageSummary": [
    ["Clarify", "grill with docs"],
    ["Do", ""],
  ],
  "stints.readsFiles": [[0], [1], [31]],
  "timeline.workedFor": [["1 min 14 s"]],
  "timeline.ready": [["Codex"]],
  "timeline.execute": [[1], [3]],
  "timeline.edit": [[1], [3]],
  "timeline.read": [[1], [3]],
  "timeline.other": [[1], [3]],
  "timeline.thoughts": [[1], [3]],
  "timeline.groupThoughts": [[1], [3]],
  "timeline.otherActions": [[1], [3]],
  "conversation.writeDocumentsHint": [["Clarify"]],
  "conversation.startStage": [["Spec"]],
  "conversation.requestCount": [
    [1, 3],
    [2, 3],
  ],
  "conversation.questionProgress": [
    [1, 3],
    [2, 3],
  ],
  "conversation.memoryPending": [[1], [2]],
  "conversation.sequence.retryTicket": [["01"]],
  "conversation.sequence.pausedCount": [[2]],
  "coreText.brief.retryUnsafe": [[{ path: "/ticket" }]],
  "conversation.sequence.awaitingMerge": [["01"]],
  "conversation.sequence.retryConflict": [["01", "shared.txt", "/worktree"]],
  "conversation.sequence.mergeConflict": [["02"]],
  "conversation.sequence.mergeBlocked": [["02"]],
  "conversation.sequence.waiting": [["01"]],
  "conversation.sequence.acceptTicket": [["12"]],
  "conversation.sequence.acceptReply": [["12"]],
  "conversation.sequence.continueAll": [[3]],
  "conversation.sequence.continueRound": [["01, 03"]],
  "conversation.sequence.continueTicket": [["01"]],
  "conversation.sequence.roundDone": [[1]],
  "conversation.sequence.ticketDone": [["01"]],
  "conversation.sequence.ended": [["01"]],
  "conversation.sequence.failed": [["01"]],
  "conversation.sequence.startFailed": [["01"]],
  "conversation.sequence.blocked": [["03", "02"]],
  "conversation.sequence.join": [["02", "04"]],
  "conversation.sequence.cycle": [["02, 04"]],
  "conversation.sequence.unknown": [["05", "9"]],
  "conversation.sequence.ready": [["02"]],
  "conversation.sequence.noEligible": [["02"]],
  "conversation.sequence.withFix": [["Ticket 03 is blocked by ticket 02."]],
  "conversation.nextStart.approve": [["Spec", "Codex"]],
  "conversation.nextStart.approveTicket": [[1, "Codex"]],
  "conversation.nextStart.approveAll": [[3, "Codex"]],
  "conversation.nextStart.approveRound": [["01, 03", "Codex"]],
  "conversation.nextStart.scopeAll": [[3]],
  "conversation.nextStart.scopeRound": [["01, 03"]],
  "conversation.nextStart.scopeTicket": [["01"]],
  "conversation.nextStart.starting": [["Spec", "Codex"]],
  "conversation.nextStart.failed": [["Spec", "Codex"]],
  "conversation.nextStart.cause": [["Clarify"]],
  "conversation.merged": [
    [undefined, "abc1234"],
    ["42", "abc1234"],
  ],
  "conversation.nextStart.ticketCause": [[1]],
  "conversation.nextStart.resumeCause": [[1]],
  "conversation.nextStart.fallback": [["old", "new"]],
  "conversation.closeStage.ready": [["Clarify"]],
  "conversation.closeStage.title": [["Spec"]],
  "conversation.closeStage.groupCount": [[2]],
  "conversation.closeStage.ticketLabel": [["02"]],
  "conversation.closeStage.stintLabel": [["s1"]],
  "conversation.closeStage.memoryConflict": [["GLOSSARY.md"]],
  "conversation.closeStage.approved": [["Clarify", "Spec"]],
  "conversation.agentWaiting": [["Codex"], ["Agent 原文"]],
  "conversation.stageBrief": [["Clarify"], ["澄清"]],
  "conversation.queued": [[1], [2]],
  "conversation.approvalCut": [[1]],
  "conversation.queuedCount": [[0], [1], [2]],
  "conversation.declineAndRedirect": [["Codex"], ["Agent 原文"]],
  "conversation.replyPlaceholder": [["Codex"], ["Agent 原文"]],
  "conversation.startHint": [
    ["Clarify", "Codex"],
    ["澄清", "Codex"],
  ],
  "topBar.branchReadOnly": [["main"]],
  "review.diff.copyHash": [["head"]],
  "stints.preparation.reasons.native": [["Antigravity CLI"]],
  "board.githubStatus.incompleteItems": [[0], [1], [2]],
  "coreText.agent.antigravityVersion": [[{ reason: "unparseable" }]],
  "coreText.agent.settingUnavailable": [[{ setting: "model", value: "old", current: "new" }]],
  "stints.modelPicker.download": [["136 MB"]],
  "coreText.github.labelledChildExcluded": [[{ issue: "12" }]],
  "coreText.github.childrenExcluded": [[{ issue: "12" }]],
  "coreText.github.relationshipCap": [[{ issue: "12" }]],
  "coreText.github.relationshipIncomplete": [[{ issue: "12" }]],
  "stints.recovery.checkpointFailedUnknown": [["disk full 原文"]],
  "stints.recovery.setupTimeout": [["60"], ["0.125"]],
  "stints.recovery.saved": [["abc123"]],
  "stints.recovery.checkpointFailed": [["/worktrees/工程", "disk full 原文"]],
  "coreText.recovery.blocked": [[{ detail: "Possible writer 123 原文" }]],
  "stints.preparation.bundledNotice": [[136], [165]],
  "coreText.agent.executableDetails": [
    [{ path: "/cache/agent", version: "0.159.3", adapter: "2.1.1" }],
  ],
  "warningCallout.title": [[1], [3]],
  "connection.errors.requestFailed": [[503], [404]],
  "coreText.agent.internalErrorDetail": [[{ detail: ": Agent diagnostic 原文" }]],
  "coreText.creation.exists": [[{ slug: "repo-name" }]],
  "coreText.creation.existsInGit": [[{ slug: "repo-name" }]],
  "board.counts": [
    [0, 0],
    [1, 1],
    [2, 3],
  ],
  "board.unstagedCount": [[0], [1], [2]],
  "column.empty": [["Stage 名称"]],
  "column.expand": [["Stage 名称", 0]],
  "column.collapse": [["Stage 名称"]],
  "card.open": [["repo/中文", "Repo title 原文"]],
  "card.attention": [[0], [1], [2]],
  "card.needsYou": [[0], [1], [2]],
  "card.progress": [["repo/中文"]],
  "planning.palette.customise": [["Repo 原文"], ["功能"], ["Latin"]],
  "planning.roadmap.moveItem": [
    ["Board", "M1 · The board"],
    ["工作项", "路线图"],
  ],
  "planning.roadmap.name": [["Repo 原文"]],
  "planning.roadmap.rename": [["Repo 原文"], ["M1 · The board"], ["路线图"], ["（中文）"]],
  "planning.roadmap.status": [["Repo 原文"]],
  "planning.roadmap.setStatus": [["Repo 原文"]],
  "planning.roadmap.target": [["Repo 原文"]],
  "planning.roadmap.setTarget": [["Repo 原文"]],
  "planning.roadmap.up": [["Repo 原文"], ["M1 · The board"]],
  "planning.roadmap.down": [["Repo 原文"], ["M1 · The board"]],
  "planning.customise.title": [["Repo 原文"], ["功能"], ["Latin"]],
  "planning.customise.commit": [["Repo 原文"]],
  "planning.setup.committed": [["Repo 原文"]],
  "planning.setup.replacesLines": [[1], [46]],
  "planning.setup.skillSummary": [
    ["Repo 原文", 10, 10, 0],
    ["Repo 原文", 0, 10, 10],
    ["Repo 原文", 1, 3, 1],
    ["Repo 原文", 0, 0, 0],
  ],
  "planning.setup.review": [[0], [4]],
  "planning.setup.changeLabel": [["Repo 原文"]],
  "planning.setup.preview": [["Repo 原文"]],
  "planning.setup.write": [[0], [1], [2]],
  "planning.setup.agentSkills": [["Repo 原文"]],
  "planning.setup.installHint": [
    ["Codex", "/to-spec", undefined],
    ["Claude Code", "/to-tickets", "~/.claude/skills/, <project>/.agents/skills/"],
  ],
  "needsYou.conditionsMet": [
    [0, 1],
    [2, 3],
  ],
  "needsYou.permissionRequest": [["Agent title 原文"]],
  "needsYou.stageReady": [["Stage 自定义"]],
  "needsYou.staleApprovalTitle": [["Stage 自定义"]],
  "needsYou.staleApprovalDetails": [["Stage 自定义"]],
  "needsYou.loginTitle": [["Codex"]],
  "needsYou.loginInstructions": [["codex login"]],
  "needsYou.ticket": [[1], [2]],
  "needsYou.waiting": [["1 min"], ["34 days"]],
  "needsYou.memoryProposalTitle": [["AGENTS.md"]],
  "needsYou.reopenStage": [["Tickets"]],
  "needsYou.declineEndsTurn": [["Codex"]],
  "needsYou.tabTitle": [
    [1, "Project 原文"],
    [2, "Project 原文"],
  ],
  "needsYou.notificationTitle": [["Project 原文"]],
  "review.diff.addedLines": [[0], [1], [2], [null]],
  "review.diff.removedLines": [[0], [1], [2], [null]],
  "review.diff.outsideLabel": [["src/中文.ts"]],
  "conversation.nextStart.startingFix": [[2, "Codex"]],
  "conversation.nextStart.failedFix": [[2, "Codex"]],
  "conversation.nextStart.findingsSentBack": [[2]],
  "review.diff.sentBack": [["Codex"]],
  "review.diff.recorded": [
    ["Finding", "resolved"],
    ["审查发现", "已解决"],
  ],
  "review.checks.commandOutput": [["npm test 原文"]],
  "review.checks.output": [["npm test 原文"]],
  "review.pr.heading": [[1], [23]],
  "review.memory.diff": [["GLOSSARY.md"]],
  "review.ship.adoptionNotice": [[undefined], [1]],
  "review.ship.shippedAt": [
    [undefined, "head"],
    [12, "head"],
  ],
  "review.ship.sentBack": [["Custom stage 原文"]],
  "review.ship.pullRequest": [[1], [23]],
  "review.ship.confirmMethod": [["squash"], ["merge"], ["rebase"]],
  "review.risks.path": [[".env"]],
  "review.checks.duration": [[0], [12]],
  "stints.copyPath": [["/repo/中文"]],
  "stints.stageStint": [["Stage 自定义"]],
  "stints.ticket": [[null], [1]],
  "stints.conversationGate": [["Stage"]],
  "stints.approvalDivider": [["Stage", "Developer", "Time", "abc"]],
  "stints.gateApproved": [["Stage 自定义"], ["审查"]],
  "stints.localApprovalStaleAfterApprove": [["Stage 自定义"], ["审查"]],
  "stints.localApprovalStale": [["Stage 自定义"], ["审查"]],
  "stints.gateReopened": [["Stage 自定义"]],
  "stints.gate": [["Stage 自定义"]],
  "stints.gateBlockedBy": [["Condition"]],
  "stints.gateConditions": [["Stage 自定义"]],
  "stints.approve": [["Stage 自定义"], ["实现"]],
  "stints.reopen": [["Stage 自定义"]],
  "stints.workflowStages": [["Workflow 自定义"]],
  "stints.stageAgent": [["Stage 自定义"]],
  "stints.briefTicket": [[1], [12]],
  "stints.steps": [[1], [2]],
  "stints.openStint": [["stint/中文"]],
  "stints.closeStint": [["stint/中文"]],
  "stints.noHandoffError": [["Agent 原文"]],
  "stints.terminalOutput": [["terminal/中文"]],
  "stints.content": [["type/中文"]],
  "stints.automaticOutcome": [["Agent 原文"]],
  "stints.permissionTitle": [["git status 中文"]],
  "coreText.gate.writeSpec": [
    [{ path: ".scratch/功能/spec.md", warning: "" }],
    [{ path: "spec.md", warning: "Repo 原文" }],
  ],
  "coreText.gate.writeTickets": [
    [{ path: ".scratch/功能/issues/NN-<slug>.md", warning: "" }],
    [{ path: "issues/", warning: "Repo 原文" }],
  ],
  "coreText.brief.blockedBy": [[{ tickets: "01" }], [{ tickets: "01, 12" }]],
  "coreText.permission.unsupportedMode": [
    [{ agent: "Codex", mode: "read-only" }],
    [{ agent: "Agent 中文", mode: "custom" }],
  ],
  "coreText.permission.alwaysApprove": [[{ agent: "Grok Build" }], [{ agent: "Agent 中文" }]],
  "coreText.agent.unavailable": [
    [{ agent: "Codex", command: "codex login" }],
    [{ agent: "Agent 中文", command: "agent login" }],
  ],
  "coreText.stream.wroteWorkflow": [
    [{ agent: "Claude Code" }],
    [{ agent: "Codex" }],
    [{ agent: "Agent 中文" }],
  ],
  "coreText.stream.installDependencies": [
    [{ manager: "pnpm", connection: "offline" }],
    [{ manager: "npm", connection: "online" }],
    [{ manager: "yarn", connection: "offline" }],
  ],
  "coreText.agent.notRegistered": [[{ agent: "codex" }]],
  "coreText.brief.decision": [[{ title: "Agents use ACP" }]],
  "coreText.stint.stopReason": [[{ reason: "max_tokens" }]],
  "coreText.agent.loginRequired": [[{ agent: "Claude Code", command: "claude auth login" }]],
  "coreText.server.diffFailed": [[{ detail: "git 原文" }]],
  "coreText.server.reviewDiffFailed": [[{ detail: "git 原文" }]],
  "coreText.server.checkpointCompareFailed": [[{ detail: "git 原文" }]],
  "coreText.server.ticketRecoveryBlocked": [[{ slug: "example", detail: "Error: 原文" }]],
  "coreText.server.ticketRecoveryKnown": [
    [
      {
        slug: "example",
        reason: "missing-authorized-ticket",
        detail: "Missing authorized ticket",
        arg0: "",
        arg1: "",
      },
    ],
  ],
  "coreText.server.ticketMergeFailed": [[{ detail: "Error: 原文" }]],
  "coreText.server.ticketStartFailed": [[{ detail: "Error: 原文" }]],
  "coreText.server.recoveryFailed": [[{ detail: "Error: 原文" }]],
};

test("project failures and live connection states are translated", () => {
  expect(zhCN.connection.errors.requestFailed(503)).toBe("项目请求失败（503）。");
  expect(zhCN.connection.errors.timeout).toBe("项目请求超时。");
  expect(zhCN.connection.errors.unreachable).toBe("无法连接项目服务器。");
  expect(zhCN.connection.errors.invalidSnapshot).toBe("项目服务器返回的快照无效。");
  expect(zhCN.connection.errors.invalidResponse).toBe("服务器返回的响应无效。");
  expect(zhCN.review.diff.files).toBe("文件");
  expect(zhCN.review.diff.diff).toBe("差异");
  expect(zhCN.review.diff.panes).toBe("审查视图");
  expect(zhCN.review.diff.details).toBe("审查详情");
  expect(zhCN.board.connecting).toBe("正在连接实时更新");
  expect(zhCN.board.reconnecting).toBe("正在重新连接 · 定期读取项目");
  expect(zhCN.board.live).toBe("实时更新中");
});

test.each([
  [["重命名", "First"], "重命名 First"],
  [["implement", "阶段"], "implement 阶段"],
  [["自定义", "功能", "工作流"], "自定义功能工作流"],
  [["Team workflow 自定义", "工作流阶段"], "Team workflow 自定义工作流阶段"],
  [["工单", 12], "工单 12"],
  [[12, "个工单"], "12 个工单"],
  [["M", 1], "M1"],
  [["名", "", "M1"], "名 M1"],
  [["名 ", "M1"], "名 M1"],
  [["名", " M1"], "名 M1"],
  [["名\t", "M1"], "名\tM1"],
  [["名", "\nM1"], "名\nM1"],
  [["执行", "/cmd"], "执行 /cmd"],
  [["/cmd", "命令"], "/cmd 命令"],
  [["路径", "~/path"], "路径 ~/path"],
  [["~/path", "路径"], "~/path 路径"],
  [["工单", "#12"], "工单 #12"],
  [["#12", "工单"], "#12 工单"],
  [["中文", ""], "中文"],
  [["", "中文"], "中文"],
  [[], ""],
  [["中文", "file."], "中文 file."],
  [["中文", "."], "中文."],
  [["file.", "中文"], "file. 中文"],
  [["かな", "/cmd"], "かな /cmd"],
  [["~/path", "カナ"], "~/path カナ"],
  [["𠀀", "A"], "𠀀 A"],
  [["A", "𠀀"], "A 𠀀"],
  [["打开", "Repo中文Name", "。"], "打开 Repo中文Name。"],
] as const)(
  "Chinese joining preserves segments and spaces only mixed boundaries: %j",
  (segments, expected) => {
    expect(joinChinese(...segments)).toBe(expected);
  },
);

test.each(["，", "。", "：", "；", "（", "）", "「", "」", "、", "！", "？", "《", "》"])(
  "Chinese joining does not add spaces next to %s",
  (punctuation) => {
    expect(joinChinese("中文", punctuation, "Latin")).toBe(`中文${punctuation}Latin`);
    expect(joinChinese("Latin", punctuation, "中文")).toBe(`Latin${punctuation}中文`);
    expect(joinChinese("中文", punctuation, "中文")).toBe(`中文${punctuation}中文`);
  },
);

test.each([",", ".", ";", ":", "!", "?", ")", "]", "}"])(
  "Chinese joining keeps closing or separating ASCII punctuation %s attached",
  (punctuation) => {
    expect(joinChinese("中文", punctuation)).toBe(`中文${punctuation}`);
    expect(joinChinese("かな", punctuation, "Latin")).toBe(`かな${punctuation}Latin`);
  },
);

test.each(["(", "[", "{"])(
  "Chinese joining keeps opening ASCII punctuation %s attached to following CJK",
  (punctuation) => {
    expect(joinChinese(punctuation, "中文")).toBe(`${punctuation}中文`);
    expect(joinChinese(punctuation, "カナ")).toBe(`${punctuation}カナ`);
    expect(joinChinese("中文", punctuation)).toBe(`中文 ${punctuation}`);
  },
);

test("Chinese catalog interpolation follows the runtime boundary rule", () => {
  expect(zhCN.planning.palette.customise("功能")).toBe("自定义功能工作流");
  expect(zhCN.planning.palette.customise("Latin")).toBe("自定义 Latin 工作流");
  expect(zhCN.planning.roadmap.rename("First")).toBe("重命名 First");
  expect(zhCN.planning.roadmap.rename("（中文）")).toBe("重命名（中文）");
  expect(zhCN.review.diff.recorded("审查发现", "已解决")).toBe("审查发现已记录为已解决。");
  expect(zhCN.stints.gateApproved("审查")).toBe("关卡已批准。阶段推进至审查。");
  expect(zhCN.stints.approve("实现")).toBe("批准实现");
  expect(zhCN.stints.approve("Design 自定义")).toBe("批准 Design 自定义");
  expect(zhCN.stints.workflowStages("Team workflow 自定义")).toBe("Team workflow 自定义工作流阶段");
});

test("Chinese catalogs have exactly the English keys and translated, nonempty entries", () => {
  function check(english: Record<string, unknown>, chinese: Record<string, unknown>, prefix = "") {
    expect(Object.keys(chinese).sort()).toEqual(Object.keys(english).sort());
    for (const [key, entry] of Object.entries(english)) {
      const path = prefix ? `${prefix}.${key}` : key;
      const translated = chinese[key];
      expect(typeof translated, path).toBe(typeof entry);
      if (entry && typeof entry === "object") {
        check(entry as Record<string, unknown>, translated as Record<string, unknown>, path);
        continue;
      }
      if (typeof entry === "function") expect(samples[path], path).toBeDefined();
      for (const args of samples[path] ?? [[]]) {
        const original =
          typeof entry === "function" ? Reflect.apply(entry, undefined, args) : entry;
        const result =
          typeof translated === "function"
            ? Reflect.apply(translated, undefined, args)
            : translated;
        expect(typeof result, path).toBe("string");
        expect((result as string).trim(), path).not.toBe("");
        if (!unchanged.has(original as string)) expect(result, path).not.toBe(original);
      }
    }
  }
  check(en, zhCN);
});

test("GitHub gate identity refusal is available in both catalogs", () => {
  expect(en.coreText["gate.identityAmbiguous"]).toBe(
    "The GitHub account or repository no longer matches Stintwork's records. Check which account gh is signed in to and whether the repository was renamed or transferred, then refresh GitHub evidence.",
  );
  expect(zhCN.coreText["gate.identityAmbiguous"]).toBe(
    "GitHub 账号或仓库与 Stintwork 的记录不再一致。请检查 gh 登录的是哪个账号，以及仓库是否已重命名或转移，然后刷新 GitHub 证据。",
  );
});

test("merge confirmation names each method naturally", () => {
  expect(["merge", "squash", "rebase"].map(en.review.ship.confirmMethod)).toEqual([
    "Confirm merge",
    "Confirm squash merge",
    "Confirm rebase merge",
  ]);
  expect(["merge", "squash", "rebase"].map(zhCN.review.ship.confirmMethod)).toEqual([
    "确认合并",
    "确认压缩合并",
    "确认变基合并",
  ]);
});

test("Antigravity readiness and login guidance is localized", () => {
  expect(en.coreText["agent.antigravityMissing"]).toContain("agy");
  expect(zhCN.coreText["agent.antigravityMissing"]).toContain("自行运行 agy");
  expect(en.coreText["agent.antigravityLogin"]).toContain("Run agy once");
  expect(zhCN.coreText["agent.antigravityLogin"]).toContain("自行运行一次 agy");
  const params = { agent: "Antigravity CLI", command: "agy" };
  expect(en.coreText["agent.loginRequired"](params)).toContain("agy");
  expect(zhCN.coreText["agent.loginRequired"](params)).toContain("运行 agy");
  expect(zhCN.coreText["agent.antigravityVersion"]({ reason: "below-tested-range" })).toContain(
    "低于测试版本",
  );
});

test("pending permission labels are localized", () => {
  expect([
    en.conversation.waitingApproval,
    en.conversation.decline,
    en.conversation.permissionApprove,
    en.conversation.permissionMore,
    en.conversation.permissionAnswering,
  ]).toEqual(["Waiting for approval", "Decline", "Approve", "More", "Answering…"]);
  expect([
    zhCN.conversation.waitingApproval,
    zhCN.conversation.decline,
    zhCN.conversation.permissionApprove,
    zhCN.conversation.permissionMore,
    zhCN.conversation.permissionAnswering,
  ]).toEqual(["等待批准", "拒绝", "批准", "更多", "正在回答…"]);
});

test("Ship action labels match in both catalogs", () => {
  expect([en.review.ship.openPr, en.review.ship.localOnly, en.review.ship.moreWays]).toEqual([
    "Create pull request",
    "Merge locally only",
    "More ways to ship",
  ]);
  expect([zhCN.review.ship.openPr, zhCN.review.ship.localOnly, zhCN.review.ship.moreWays]).toEqual([
    "创建拉取请求",
    "仅合入本地",
    "其他交付方式",
  ]);
});
