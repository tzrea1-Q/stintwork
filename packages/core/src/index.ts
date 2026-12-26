// SPDX-License-Identifier: Apache-2.0

export {
  type CoreText,
  CoreTextError,
  type CoreTextMessage,
  coreText,
  coreTextEnglish,
  coreTextFields,
  coreTextWire,
  errorText,
  isCoreTextMessage,
  readCoreTextWire,
} from "./core-text.js";
export { reviewStanding } from "./review-standing.js";
export {
  deriveWorkItemSlug,
  prepareWorkItemCreation,
  type WorkItemCreation,
} from "./create-work-item.js";
export {
  type GithubEvidenceInput,
  githubEvidenceDigest,
  githubEvidenceDigestV2,
  githubEvidenceDigestV3,
  githubEvidenceJson,
  githubEvidenceJsonV2,
  githubEvidenceJsonV3,
} from "./github-evidence.js";
export { githubWorkflowPath } from "./github-workflow-path.js";
export { remainingReview, riskyPathAccepted } from "./review-evidence.js";
export { activeStints, updateActiveStints, isRiskyPaths, type RiskyPath } from "./stints.js";
export type Health = {
  ok: true;
  repo: string;
};
export type {
  AgentAvailability,
  AgentCapabilityProfile,
  AgentPermissionOption,
  AgentPreparationProgress,
  AgentProfile,
  AgentSelection,
  AgentSkillLocation,
} from "./agents.js";
export { agentUnavailable } from "./agents.js";
export {
  type AttentionItem,
  type AttentionItemSource,
  type CheckpointWarningAttentionItem,
  deriveAttentionItems,
  type GateAttentionItem,
  type HandoffUnresolvedAttentionItem,
  type LoginRequiredAttentionItem,
  type PermissionAttentionItem,
  type StaleApprovalAttentionItem,
} from "./attention.js";
export {
  type Brief,
  type BriefHandoff,
  type BriefInput,
  type BriefPointer,
  briefAvailability,
  compileBrief,
  formatBlockers,
  gateOutputInstruction,
  type Language,
  languageInstruction,
  stageCloseInstruction,
  waitingMessageInstruction,
  reReviewBriefSection,
} from "./brief.js";
export { bundledWorkflowYaml as builtInWorkflowYaml } from "./bundled-workflows.js";
export {
  type CheckExecution,
  type CheckLiveMessage,
  type CheckResult,
  type CheckStatus,
  failureExcerpt,
  failureLine,
  isCheckExecution,
  latestCheckResults,
  type WorkItemChecks,
} from "./checks.js";
export {
  type DeveloperNote,
  hasUnresolvedHandoff,
  pendingDeveloperNotes,
  stageUnresolvedHandoff,
} from "./developer-notes.js";
export {
  type FindingAxis,
  type FindingSeverity,
  isFindingContent,
  isReviewFindings,
  type ReviewFinding,
  type ReviewFindings,
} from "./findings.js";
export { firstStintWorkflow } from "./first-stint-workflow.js";
export { type GateCondition, githubTicketsDependencyReady } from "./gate-output.js";
export {
  approvalReopenState,
  type GateRecord,
  type GateWorkItem,
  gateReadiness,
  gateStints,
  implementTicketGate,
  gateUnresolvedItems,
  githubGateIncludesTickets,
  workflowGate,
} from "./gates.js";
export { unifiedLineDiff } from "./line-diff.js";
export { markdownBody, markdownSection, plainParagraph } from "./markdown-sections.js";
export {
  deriveMemoryProposals,
  isProjectMemoryPath,
  type MemoryProposalAttentionItem,
} from "./memory-proposals.js";
export {
  defaultPermissionLevel,
  isPermissionLevel,
  type PermissionLevel,
  permissionLevels,
  permissionPaths,
  permissionPlan,
  permissionPlanDetails,
  permissionPolicy,
  projectPermissionLevel,
  updateProjectPermissionLevel,
} from "./permission-levels.js";
export { indexProject, isOptionalGithubRemote, type ProjectSnapshot } from "./project.js";
export {
  type CheckCommand,
  defaultCheckCommands,
  type ProjectConfig,
  readProjectConfig,
} from "./project-config.js";
export * from "./pull-requests.js";
export { questionContent } from "./question-answers.js";
export {
  parseReviewDecisions,
  parseReviewDeveloperNotes,
  type ReviewDecision,
  recordReviewDecision,
  recordReviewDeveloperNote,
} from "./review-decisions.js";
export {
  configuredChecks,
  type EvidenceContext,
  evidenceStale,
  isOwnRecordPath,
  failedChecksApproval,
  failedChecksForApproval,
  latestReviewStint,
  type ReviewGateCondition,
} from "./review-evidence.js";
export type {
  RichStintEvent,
  StintToolContent,
  StintToolFields,
  StintToolUpdate,
} from "./rich-stint-events.js";
export { assignMilestones, type Milestone, parseRoadmap } from "./roadmap.js";
export { editRoadmap, type RoadmapChange, serializeRoadmap } from "./roadmap-editing.js";
export { type SequenceStatus, sequenceStatus } from "./sequence-status.js";
export { detectSetup, type SetupReport } from "./setup.js";
export {
  planSetup,
  type SetupChange,
  type SetupCheckId,
  type SetupPlan,
  setupPaths,
} from "./setup-plan.js";
export {
  type AgentSkillAvailability,
  knownSkillLocation,
  type StageSkillAvailability,
  skillAvailability,
} from "./skill-availability.js";
export { stageAgent, workflowStageAgent } from "./stage-agent.js";
export {
  type MergeRecord,
  readWorkflow,
  resolveStages,
  type StagedIndex,
  type StagedWorkItem,
  type StageRecords,
  workflowMerge,
} from "./stages.js";
export { isTicketScope, type StartIntent, type TicketScope } from "./start-intent.js";
export { pendingStintPermissions } from "./stint-permissions.js";
export { pendingStintQuestions } from "./stint-questions.js";
export {
  type StintSetting,
  type StintSettings,
  settingOption,
  stintConfigOptions,
  stintSettings,
} from "./stint-settings.js";
export {
  applyStintLogEntry,
  type CheckpointWarning,
  foldStintLog,
  indexStints,
  isBriefHandoff,
  isCheckpointWarnings,
  isMergeConflicts,
  isStintEvent,
  isStintLogEntry,
  mergeStintEvent,
  reconstructReplies,
  type Stint,
  type StintEvent,
  type StintLaunch,
  type StintLiveMessage,
  type StintLogEntry,
  type StintLogEvent,
  type StintPhase,
  type StintProcessAttempt,
  type StintProgress,
  type StintRecovery,
  type StintRecoveryData,
  type StintRecoveryEntry,
  type StintStatus,
  type StintSummary,
  type TicketConflict,
  type TicketRetention,
  isTicketConflict,
  summarizeStint,
} from "./stints.js";
export { questionsFromSchema, type StructuredQuestion } from "./structured-questions.js";
export {
  eligibleTickets,
  pausedTickets,
  selectNextTicket,
  ticketBranchPrefix,
  isTicketWorktree,
  ticketBaseline,
  ticketsForSelection,
  stageHistory,
  ticketAttempts,
  ticketStintLimit,
  type TicketSelection,
} from "./ticket-sequence.js";
export { composeWorkItemFiles } from "./work-item-files.js";
export {
  createMemoryRepoFiles,
  indexWorkItems,
  orderTickets,
  type RepoFiles,
  type Spec,
  type Ticket,
  type Warning,
  type WorkItem,
  type WorkItemIndex,
} from "./work-items.js";
export {
  type BoardColumn,
  builtInWorkflows,
  type GateKind,
  loadWorkflows,
  parseWorkflowDefinition,
  type StageId,
  type WorkflowDefinition,
  type WorkflowDefinitions,
  type WorkflowId,
  type WorkflowIndex,
  type WorkflowStage,
} from "./workflows.js";

export type { TicketRoundReason } from "./ticket-round-reason.js";
