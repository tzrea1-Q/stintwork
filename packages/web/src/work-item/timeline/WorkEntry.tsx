// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkEntryRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkEntryRow.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/DiffStatLabel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ShellCommandBlock.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineToolActivityIcon.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/CommandOutputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { diffLines } from "diff";
import type { ReactNode } from "react";
import type { StintEvent, StintToolContent } from "@stintwork/core";
import {
  Brain,
  Eye,
  FilePenLine,
  Globe,
  MessageCircle,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import { requestKinds } from "../../attention-kinds";
import { stintEventKind, useLanguage } from "../../i18n/language";
import { CodeBlock } from "../../ui/CodeBlock";
import { AnimatedDisclosure } from "./AnimatedDisclosure";
import { Activity } from "./LiveProgress";
import { readableToolOutput } from "../../tool-output";
import { liveThoughtLine, liveWorkEntryLabel } from "./summary";
import {
  getQuestionAnswerPreview,
  getQuestionAnswerText,
  getQuestionTextPreview,
  hasQuestionAnswer,
  questionDisplayText,
} from "./question-answer";

type WorkEvent = Extract<StintEvent, { type: "thought" | "tool_call" | "file_edit" }>;

export function QuestionEntry({
  event,
  waiting = false,
  request,
}: {
  waiting?: boolean;
  request?: Extract<StintEvent, { type: "question_request" }>;
  event: Extract<StintEvent, { type: "question_request" | "question_answer" }>;
}) {
  const { t } = useLanguage();
  if (event.type === "question_request") {
    const message = `${waiting ? t.conversation.waitingYourAnswer : t.conversation.inputRequested} · ${questionDisplayText(event.message, t)}`;
    return (
      <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        <requestKinds.question.icon className="size-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate" data-truncate title={message}>
          {message}
        </span>
      </div>
    );
  }
  const answers = event.answers ?? {};
  const heading =
    getQuestionTextPreview(request, t) ||
    (request ? questionDisplayText(request.message, t) : t.conversation.inputRequested);
  const preview =
    event.outcome === "accept"
      ? getQuestionAnswerPreview(answers, t)
      : event.outcome === "decline"
        ? t.conversation.declined
        : event.outcome === "expired"
          ? t.conversation.inputExpired
          : t.stints.cancelled;
  const label = (
    <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
      <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate" data-truncate title={heading}>
        {heading}
      </span>
      {preview && (
        <span className="min-w-0 truncate text-foreground" data-truncate title={preview}>
          {preview}
        </span>
      )}
    </span>
  );
  if (!request || event.outcome !== "accept" || !hasQuestionAnswer(answers, t))
    return <div className="min-h-(--conversation-row-height)">{label}</div>;
  return (
    <AnimatedDisclosure label={label}>
      <div className="ml-7 space-y-2">
        {request.questions
          .filter((question) => !question.id.endsWith("_note"))
          .map((question) => {
            const answer = getQuestionAnswerText(answers[question.id], t);
            const note = getQuestionAnswerText(answers[`${question.id}_note`], t);
            if (!answer && !note) return null;
            return (
              <div key={question.id} className="space-y-1 text-sm">
                <p className="whitespace-pre-wrap text-muted-foreground">
                  {questionDisplayText(question.title || question.prompt, t)}
                </p>
                {answer && <p className="ml-3 whitespace-pre-wrap">{answer}</p>}
                {note && <p className="ml-3 whitespace-pre-wrap">{note}</p>}
              </div>
            );
          })}
        {Object.entries(answers).map(([id, value]) => {
          if (
            !id.endsWith("_note") ||
            request.questions.some((question) => question.id === id.slice(0, -5))
          )
            return null;
          const note = getQuestionAnswerText(value, t);
          return (
            note && (
              <div key={id} className="space-y-1 text-sm">
                <p className="whitespace-pre-wrap text-muted-foreground">
                  {t.conversation.codexNote}
                </p>
                <p className="ml-3 whitespace-pre-wrap">{note}</p>
              </div>
            )
          );
        })}
      </div>
    </AnimatedDisclosure>
  );
}

export function WorkEntry({
  event,
  worktreePath,
  approval,
  live = false,
  finished = false,
}: {
  event: WorkEvent;
  worktreePath?: string;
  approval?: ReactNode;
  live?: boolean;
  finished?: boolean;
}) {
  const { t } = useLanguage();
  const kind = event.type === "tool_call" ? event.kind : event.type;
  const Icon =
    kind === "thought"
      ? Brain
      : kind === "execute"
        ? Terminal
        : kind === "read"
          ? Eye
          : kind === "search"
            ? Search
            : kind === "fetch"
              ? Globe
              : ["file_edit", "edit", "delete", "move"].includes(kind ?? "")
                ? FilePenLine
                : Wrench;
  const rawLabel =
    event.type === "thought"
      ? liveThoughtLine(event.text)
      : liveWorkEntryLabel(event, worktreePath, t);
  const label =
    finished && rawLabel === t.timeline.liveAction ? t.stints.toolKinds.other : rawLabel;
  const content = event.type === "tool_call" ? (event.content ?? []) : [];
  const output = event.type === "tool_call" ? event.output : undefined;
  const diff =
    event.type === "file_edit" && event.oldText !== undefined && event.newText !== undefined
      ? diffLines(event.oldText ?? "", event.newText)
      : undefined;
  const additions = diff?.reduce((sum, part) => sum + (part.added ? part.count : 0), 0);
  const deletions = diff?.reduce((sum, part) => sum + (part.removed ? part.count : 0), 0);
  const line = (
    <span className="flex min-w-0 items-center gap-2 text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height) text-muted-foreground">
      {live ? (
        <Activity label={label} icon={Icon} />
      ) : (
        <>
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate" data-truncate title={label}>
            {label}
          </span>
        </>
      )}
      {diff && (
        // biome-ignore lint/a11y/useSemanticElements: a compact inline diff statistic is not a form fieldset.
        <span
          role="group"
          className="inline-flex gap-1 font-mono tabular-nums"
          aria-label={t.timeline.diffStats(additions ?? 0, deletions ?? 0)}
        >
          <span className="text-success-foreground">+{additions}</span>
          <span className="text-destructive">−{deletions}</span>
        </span>
      )}
    </span>
  );
  const formatContent = (item: StintToolContent) =>
    item.type === "text"
      ? readableToolOutput(item.text)
      : item.type === "diff"
        ? `${item.path}\n${item.oldText !== null ? `${t.stints.previousContent}\n${item.oldText}\n` : ""}${t.stints.newContent}\n${item.newText}`
        : item.type === "terminal"
          ? t.stints.terminalOutput(item.terminalId)
          : JSON.stringify(item.content, null, 2);
  return (
    <div className="min-w-0">
      <AnimatedDisclosure label={line}>
        <div className="ml-7 min-w-0">
          {event.type === "thought" && (
            <p className="whitespace-pre-wrap text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height)">
              {event.text}
            </p>
          )}
          {event.type === "file_edit" && (
            <CodeBlock className="max-h-80">{`${t.stints.previousContent}\n${event.oldText ?? ""}\n${t.stints.newContent}\n${event.newText ?? ""}`}</CodeBlock>
          )}
          {event.type === "tool_call" && (
            <p className="text-sm text-muted-foreground">
              {event.title ?? event.toolCallId} ·{" "}
              {stintEventKind(event.kind ?? "other", t.stints.toolKinds)}
              {!(
                finished &&
                (!event.status || event.status === "in_progress" || event.status === "pending")
              ) && ` · ${t.stints.progress[event.status ?? "pending"]}`}
            </p>
          )}
          {event.type === "tool_call" && event.command && <CodeBlock>{event.command}</CodeBlock>}
          {event.type === "tool_call" &&
            event.locations?.map((location) => (
              <p key={`${location.path}:${location.line}`}>
                <code>
                  {location.path}
                  {location.line === undefined ? "" : `:${location.line}`}
                </code>
              </p>
            ))}
          {content.length > 0 && (
            <CodeBlock className="max-h-80">{content.map(formatContent).join("\n\n")}</CodeBlock>
          )}
          {output && <CodeBlock className="max-h-80">{readableToolOutput(output)}</CodeBlock>}
        </div>
      </AnimatedDisclosure>
      {approval}
    </div>
  );
}
