// SPDX-License-Identifier: Apache-2.0

import {
  type AgentProfile,
  pendingStintPermissions,
  pendingStintQuestions,
  type Stint,
  type StintEvent,
  type StintToolContent,
} from "@stintwork/core";
import { Check, FileCode2, ListChecks, MessageCircle, Wrench } from "lucide-react";
import { m } from "motion/react";
import { useRef, useState } from "react";
import type { Catalog } from "./i18n/en";
import { renderCoreText, stintEventKind, useLanguage } from "./i18n/language";
import { newlyArrived } from "./moments";
import { PermissionAnswer } from "./PermissionAnswer";
import { PermissionDetails } from "./PermissionDetails";
import { recoveryStatus, StintRecovery } from "./StintRecovery";
import { readableToolOutput } from "./tool-output";
import { Timeline } from "./work-item/timeline/Timeline";
import { deriveTimelineRows } from "./work-item/timeline/rows";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { CodeBlock } from "./ui/CodeBlock";
import { Disclosure } from "./ui/Disclosure";
import { Markdown } from "./ui/Markdown";
import { blur, shift, spring, useReducedMotionSafe } from "./ui/motion";

function SendAgain({ stintId, text }: { stintId: string; text: string }) {
  const { t } = useLanguage();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [sent, setSent] = useState(false);
  const id = useRef(crypto.randomUUID());
  async function send() {
    setPending(true);
    setError(false);
    try {
      const response = await fetch(`/api/stints/${encodeURIComponent(stintId)}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: id.current, text }),
      });
      if (!response.ok) throw new Error();
      setSent(true);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <div>
      <Button
        type="button"
        variant="outline"
        disabled={pending || sent}
        onClick={() => void send()}
      >
        {t.conversation.sendAgain}
      </Button>
      {error && <p role="alert">{t.conversation.actionFailed}</p>}
    </div>
  );
}

function toolOutput(content: StintToolContent, t: Catalog): string {
  if (content.type === "text") return readableToolOutput(content.text);
  if (content.type === "diff")
    return `${content.path}\n${content.oldText !== null ? `${t.stints.previousContent}\n${content.oldText}\n` : ""}${t.stints.newContent}\n${content.newText}`;
  if (content.type === "terminal") return t.stints.terminalOutput(content.terminalId);
  return t.stints.content(String(content.content.type ?? t.stints.unknown));
}

function PermissionPrompt({
  stint,
  event,
  replay,
  profile,
  conversation,
}: {
  stint: Stint;
  conversation: boolean;
  event: Extract<StintEvent, { type: "permission_request" }>;
  replay: boolean;
  profile?: AgentProfile;
}) {
  const { t } = useLanguage();
  const decision = stint.events.find(
    (entry) =>
      entry.type === "permission" &&
      entry.requestId === event.requestId &&
      (event.attemptId === undefined || entry.attemptId === event.attemptId),
  );
  const pending =
    !replay &&
    pendingStintPermissions(stint).find(
      (request) =>
        request.requestId === event.requestId &&
        (event.attemptId === undefined || request.attemptId === event.attemptId),
    );

  let outcome = event.automatic
    ? !replay && stint.status === "running"
      ? t.stints.answeringAutomatically
      : t.stints.noAutomaticAnswer
    : replay && stint.status === "running"
      ? t.stints.noAnswer
      : t.stints.permissionExpired;
  if (
    stint.events.some(
      (entry) =>
        entry.type === "permission_delivery" &&
        entry.requestId === event.requestId &&
        entry.attemptId === event.attemptId &&
        entry.outcome === "failed",
    )
  )
    outcome = t.needsYou.permissionFailed;
  if (decision?.type === "permission") {
    if (decision.decision.outcome === "selected") {
      const optionId = decision.decision.optionId;
      const failed = stint.events.some(
        (entry) =>
          entry.type === "permission_delivery" &&
          entry.requestId === event.requestId &&
          entry.attemptId === event.attemptId &&
          entry.outcome === "failed",
      );
      outcome = failed
        ? t.needsYou.permissionFailed
        : (event.options.find((option) => option.optionId === optionId)?.name ?? optionId);
      if (decision.automatic && !failed) outcome = t.stints.automaticOutcome(outcome);
    } else
      outcome =
        decision.decision.outcome === "failed"
          ? decision.decision.reason
          : t.stints.permissionCancelledShort;
  }
  if (conversation) {
    let subject = event.title ?? event.toolCallId;
    if (event.details) {
      try {
        const input = JSON.parse(event.details)?.rawInput;
        const command: unknown = input?.command;
        if (typeof command === "string") subject = command;
        else if (Array.isArray(command) && command.every((part) => typeof part === "string"))
          subject = command.join(" ");
      } catch {
        // Older permission details may be plain text.
      }
    }
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        {event.kind === "switch_mode" && (
          <ListChecks className="size-icon-sm shrink-0" aria-hidden="true" />
        )}
        {subject} · {pending ? t.conversation.waitingBelow : outcome}
      </p>
    );
  }
  return (
    <section
      className="stint-permission rounded-md border border-attention/30 p-3"
      aria-label={t.stints.permissionTitle(event.title ?? event.toolCallId)}
    >
      <strong>{event.title ?? t.stints.permissionRequested}</strong>
      {event.kind && (
        <span className="muted text-muted-foreground">
          {" "}
          · {stintEventKind(event.kind, t.stints.toolKinds)}
        </span>
      )}
      {pending ? (
        <>
          <PermissionAnswer
            notify
            inline
            showContext={false}
            stintId={stint.id}
            request={pending}
            profile={profile}
          />
        </>
      ) : (
        <>
          <PermissionDetails details={event.details} />
          <p role="status">
            {decision?.type === "permission" &&
              decision.decision.outcome === "selected" &&
              !stint.events.some(
                (entry) =>
                  entry.type === "permission_delivery" &&
                  entry.requestId === event.requestId &&
                  entry.attemptId === event.attemptId &&
                  entry.outcome === "failed",
              ) && (
                <>
                  <span className="text-muted-foreground">{t.stints.permissionAnswered}</span>{" "}
                </>
              )}
            {outcome}
          </p>
        </>
      )}
    </section>
  );
}

export function StintStream({
  stint,
  replay = false,
  profile,
  conversation = false,
}: {
  stint: Stint;
  replay?: boolean;
  profile?: AgentProfile;
  conversation?: boolean;
}) {
  const { t } = useLanguage();
  const reduced = useReducedMotionSafe();
  const ids = stint.events.filter((event) => event.type === "message").map((event) => event.id);
  const known = useRef(new Set(ids));
  const arriving = new Set(newlyArrived(known.current, ids));
  for (const id of ids) known.current.add(id);
  const waitingForPermission = pendingStintPermissions(stint).length > 0;
  const waitingForQuestion = pendingStintQuestions(stint).length > 0;
  const hasLiveWork =
    conversation && deriveTimelineRows(stint).some((row) => row.kind === "work-live");
  const renderEvent = (event: StintEvent, index: number) => {
    if (event.type === "plan") {
      const occurrences = new Map<string, number>();
      return (
        event.type === "plan" && (
          <section
            key={event.id}
            className="stint-plan rounded-md border border-input bg-muted p-3 [&_h4]:mb-3 [&_h4]:flex [&_h4]:items-center [&_h4]:gap-2 [&_li]:flex [&_li]:items-center [&_li]:gap-2 [&_li]:py-1 [&_ol]:m-0 [&_ol]:list-none [&_ol]:p-0 [&_small]:ml-auto [&_small]:text-muted-foreground"
            aria-label={t.stints.stintPlan}
          >
            <h4>
              <ListChecks className="size-icon-sm shrink-0" aria-hidden="true" />
              {t.stints.plan}{" "}
              <span className="muted text-muted-foreground">
                {event.entries.filter((entry) => entry.status === "completed").length}/
                {event.entries.length}
              </span>
            </h4>
            <ol>
              {event.entries.map((entry) => {
                const occurrence = (occurrences.get(entry.content) ?? 0) + 1;
                occurrences.set(entry.content, occurrence);
                return (
                  <li
                    key={`${entry.content}:${occurrence}`}
                    className={
                      entry.status === "completed"
                        ? "stint-step-completed text-success-foreground"
                        : ""
                    }
                  >
                    {entry.status === "completed" && (
                      <Check className="size-icon-sm shrink-0" aria-hidden="true" />
                    )}
                    <span>{entry.content}</span>
                    <small>
                      <Badge
                        variant={
                          entry.status === "completed"
                            ? "success"
                            : entry.status === "in_progress"
                              ? "accent"
                              : "secondary"
                        }
                      >
                        {t.stints.progress[entry.status]}
                      </Badge>
                    </small>
                  </li>
                );
              })}
            </ol>
          </section>
        )
      );
    }
    if (
      event.type === "permission" &&
      event.requestId &&
      stint.events.some(
        (entry) => entry.type === "permission_request" && entry.requestId === event.requestId,
      )
    )
      return null;
    if (event.type === "permission_delivery") return null;
    if (event.type === "conversation_state") return null;
    const key =
      "requestId" in event
        ? `${event.requestId}:${"attemptId" in event ? (event.attemptId ?? "legacy") : "legacy"}`
        : "id" in event
          ? event.id
          : "toolCallId" in event
            ? `${event.type}:${event.toolCallId}:${"path" in event ? event.path : ""}`
            : index;
    return (
      <m.div
        id={event.type === "message" ? `message-${stint.id}-${event.id}` : undefined}
        tabIndex={event.type === "message" ? -1 : undefined}
        data-arriving={event.type === "message" && arriving.has(event.id) ? "true" : undefined}
        initial={
          event.type === "message" && arriving.has(event.id)
            ? reduced
              ? { opacity: 0 }
              : { opacity: 0, y: shift.arrive, filter: `blur(${blur.swap}px)` }
            : false
        }
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        transition={spring.arrive}
        className={`stint-event min-w-0 border-b border-border py-3 focus:outline focus:outline-2 focus:outline-ring [overflow-wrap:anywhere] stint-event-${event.type}`}
        key={`${event.type}:${key}`}
      >
        {(event.type === "message" || event.type === "thought") && (
          <div>
            {event.type === "thought" && <small>{t.stints.agentThought}</small>}
            <Markdown className={event.type === "thought" ? "text-muted-foreground" : undefined}>
              {event.type === "message" ? renderCoreText(event.message, event.text, t) : event.text}
            </Markdown>
          </div>
        )}
        {event.type === "developer_message" && (
          <div className="ml-auto w-fit max-w-[80%] rounded-lg bg-muted p-3 text-sm">
            <span className="sr-only">{t.conversation.developer}</span>
            <p className="m-0 whitespace-pre-wrap">{event.text}</p>
            {event.delivery && (
              <small className="text-muted-foreground">
                {event.delivery === "queued"
                  ? t.conversation.queued(
                      stint.events
                        .filter(
                          (entry) =>
                            entry.type === "developer_message" && entry.delivery === "queued",
                        )
                        .findIndex(
                          (entry) => entry.type === "developer_message" && entry.id === event.id,
                        ) + 1,
                    )
                  : event.delivery === "delivered"
                    ? t.conversation.delivered
                    : event.delivery === "uncertain"
                      ? t.conversation.deliveryUncertain
                      : t.conversation.undelivered}
              </small>
            )}
            {event.delivery === "uncertain" && stint.status === "running" && !stint.finishing && (
              <SendAgain stintId={stint.id} text={event.text} />
            )}
          </div>
        )}
        {event.type === "tool_call" && (
          <div>
            <div className="stint-tool-heading flex flex-wrap items-start gap-2 [&>span]:ml-auto [&>span]:text-muted-foreground">
              <Wrench className="size-icon-sm shrink-0" aria-hidden="true" />
              <strong>{event.title ?? event.toolCallId}</strong>
              <span>
                {stintEventKind(event.kind ?? "other", t.stints.toolKinds)} ·{" "}
                <Badge
                  variant={
                    event.status === "completed"
                      ? "success"
                      : event.status === "failed"
                        ? "danger"
                        : event.status === "in_progress"
                          ? "accent"
                          : "secondary"
                  }
                >
                  {t.stints.progress[event.status ?? "pending"]}
                </Badge>
              </span>
            </div>
            {event.locations?.map((location) => (
              <p key={`${location.path}:${location.line}`}>
                <code>
                  {location.path}
                  {location.line !== undefined ? `:${location.line}` : ""}
                </code>
              </p>
            ))}
            {event.content?.length || event.output ? (
              <Disclosure
                label={t.stints.toolOutput}
                className="stint-tool-output [&_summary]:text-muted-foreground"
              >
                {!!event.content?.length && (
                  <CodeBlock className="max-h-64">
                    {event.content.map((content) => toolOutput(content, t)).join("\n\n")}
                  </CodeBlock>
                )}
                {event.output && (
                  <CodeBlock className="max-h-64">{readableToolOutput(event.output)}</CodeBlock>
                )}
              </Disclosure>
            ) : null}
          </div>
        )}
        {event.type === "file_edit" && (
          <div className="stint-file-edit flex flex-wrap items-center gap-2 [&_code]:text-success-foreground">
            <FileCode2 className="size-icon-sm shrink-0" aria-hidden="true" />
            <strong>{t.stints.fileEdit}</strong>
            <code>{event.path}</code>
          </div>
        )}
        {event.type === "permission_request" && (
          <PermissionPrompt
            stint={stint}
            event={event}
            replay={replay}
            profile={profile}
            conversation={conversation}
          />
        )}
        {event.type === "question_request" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <MessageCircle className="size-icon-sm shrink-0" aria-hidden="true" />
            {t.conversation.inputRequested} · {event.message}
          </p>
        )}
        {event.type === "question_answer" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <MessageCircle className="size-icon-sm shrink-0" aria-hidden="true" />
            {event.outcome === "expired"
              ? t.conversation.inputExpired
              : `${t.conversation.inputAnswered} · ${
                  event.outcome === "accept"
                    ? Object.values(event.answers)
                        .map((answer) =>
                          Array.isArray(answer) ? answer.join(", ") : String(answer),
                        )
                        .join(", ")
                    : event.outcome === "decline"
                      ? t.conversation.declined
                      : t.stints.cancelled
                }`}
          </p>
        )}
        {event.type === "permission" && (
          <p>
            {t.stints.permission}
            {event.automatic ? t.stints.automatic : ""} · {event.title ?? event.toolCallId} ·{" "}
            {event.decision.outcome === "selected"
              ? event.decision.optionId
              : event.decision.outcome === "failed"
                ? t.stints.progress.failed
                : t.stints.cancelled}
          </p>
        )}
        {event.type === "other" && (
          <Disclosure label={stintEventKind(event.kind, t.stints.sessionUpdateKinds)}>
            <CodeBlock>{JSON.stringify(event.update, null, 2)}</CodeBlock>
          </Disclosure>
        )}
      </m.div>
    );
  };
  return (
    <div className="stint-stream min-w-0 [overflow-wrap:anywhere]">
      {stint.brief.language && (
        <p className="text-xs text-muted-foreground">
          {t.conversation.agentLanguage}: {stint.brief.language === "en" ? "English" : "简体中文"}
        </p>
      )}
      <StintRecovery
        stint={stint}
        variant={
          conversation && (stint.status !== "running" || stint.recovery?.state === "resumed")
            ? "history"
            : "card"
        }
      />
      <div
        className={`stint-messages stint-event-log ${conversation ? "" : "max-h-[440px] overflow-y-auto"}`}
        role="log"
        aria-label={t.stints.messages}
        aria-live="polite"
      >
        {conversation ? (
          <Timeline stint={stint} profile={profile} renderEvent={renderEvent} />
        ) : (
          stint.events.map(renderEvent)
        )}
        {stint.error && stint.recovery?.state !== "fallback" && (
          <p role="alert" className="warning text-attention-foreground">
            {renderCoreText(stint.errorMessage, stint.error, t)}
          </p>
        )}
      </div>
      {(!conversation ||
        (stint.status === "running" &&
          !waitingForPermission &&
          !replay &&
          (!hasLiveWork ||
            waitingForPermission ||
            waitingForQuestion ||
            stint.waiting ||
            stint.finishing))) && (
        <p
          className={`stint-stream-status ${conversation && (waitingForPermission || waitingForQuestion || (stint.waiting && !stint.finishing)) ? "text-attention-foreground" : "text-muted-foreground"}`}
          role="status"
          aria-label={t.stints.stint}
        >
          {stint.status === "running" && !replay ? (
            conversation && waitingForPermission ? (
              t.stints.waitingPermission
            ) : waitingForQuestion ? (
              t.conversation.inputRequested
            ) : conversation && stint.finishing ? (
              t.conversation.collectingHandoff
            ) : conversation && stint.waiting ? (
              t.conversation.waiting
            ) : stint.recovery?.state && stint.recovery.state !== "resumed" ? (
              recoveryStatus(stint, t)
            ) : waitingForPermission ? (
              t.stints.waitingPermission
            ) : (
              t.stints.streaming
            )
          ) : (
            <>
              {t.stints.stint}{" "}
              <Badge
                variant={
                  stint.status === "finished"
                    ? "success"
                    : stint.status === "failed" || stint.status === "preparation-failed"
                      ? "danger"
                      : "secondary"
                }
              >
                {t.stints.statuses[stint.status]}
              </Badge>
            </>
          )}
        </p>
      )}
    </div>
  );
}
