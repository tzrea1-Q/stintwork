// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelinePendingApprovalRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineUserMessageRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ThreadDetailsTasks.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ProposedPlanCard.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineAssistantRows.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessageCopyButton.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  type AgentProfile,
  pendingStintPermissions,
  pendingStintQuestions,
  permissionPlanDetails,
  type Stint,
  type StintEvent,
  type StintToolContent,
} from "@stintwork/core";
import {
  Check,
  Circle,
  CircleCheck,
  Copy,
  FileCode2,
  ListChecks,
  LoaderCircle,
  MessageCircle,
  Terminal,
  FilePenLine,
  Eye,
  Wrench,
} from "lucide-react";
import { m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { Catalog } from "./i18n/en";
import { renderCoreText, stintEventKind, useLanguage } from "./i18n/language";
import { newlyArrived } from "./moments";
import { PermissionAnswer } from "./PermissionAnswer";
import { PermissionDetails } from "./PermissionDetails";
import { recoveryStatus, StintRecovery } from "./StintRecovery";
import { readableToolOutput } from "./tool-output";
import { Timeline } from "./work-item/timeline/Timeline";
import { localizeHandoffHeadings } from "./work-item/timeline/rows";
import { AnimatedDisclosure } from "./work-item/timeline/AnimatedDisclosure";
import { requestKinds } from "./attention-kinds";
import { permissionSubject } from "./work-item/permission-subject";
import { ApprovalText } from "./work-item/ApprovalText";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { CodeBlock } from "./ui/CodeBlock";
import { Disclosure } from "./ui/Disclosure";
import { Markdown } from "./ui/Markdown";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";
import { blur, shift, spring, useReducedMotionSafe } from "./ui/motion";

// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessageCopyButton.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
function CopyMessage({ text, at }: { text: string; at?: string }) {
  const { t, language } = useLanguage();
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(t.stints.copied);
    } catch {
      setMessage(t.timeline.copyMessageFailed);
    }
  }
  return (
    <div className="mt-1 flex items-center gap-2 text-sm leading-4 text-muted-foreground">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t.timeline.copyMessage} onClick={copy}>
              <Copy aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t.timeline.copyMessage}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {at && Number.isFinite(Date.parse(at)) && (
        <time dateTime={at}>
          {new Intl.DateTimeFormat(language, { timeStyle: "short" }).format(new Date(at))}
        </time>
      )}
      <span role="status" className="sr-only">
        {message}
      </span>
    </div>
  );
}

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
  attachedTool,
}: {
  stint: Stint;
  conversation: boolean;
  attachedTool?: Extract<StintEvent, { type: "tool_call" }>;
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

  const isPending = !!pending;
  const row = useRef<HTMLDivElement>(null);
  const identity = `permission:${JSON.stringify([stint.id, event.logicalRequestId ?? event.requestId])}`;
  useEffect(() => {
    if (!conversation || !isPending || permissionPlanDetails(event.details) !== undefined) return;
    const focus = () => {
      row.current?.scrollIntoView?.({ block: "nearest" });
      row.current
        ?.querySelector<HTMLButtonElement>("[data-permission-primary]")
        ?.focus({ preventScroll: true });
    };
    const selected = new URL(window.location.href).searchParams.get("request");
    let mounted = true;
    if (selected === identity)
      queueMicrotask(() => {
        if (mounted) focus();
      });
    const open = (e: Event) => {
      if ((e as CustomEvent<string>).detail === identity) focus();
    };
    window.addEventListener("stintwork:request", open);
    return () => {
      mounted = false;
      window.removeEventListener("stintwork:request", open);
    };
  }, [conversation, isPending, event.details, identity]);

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
    const subject = permissionSubject(event, attachedTool, stint.events);
    if (permissionPlanDetails(event.details) !== undefined)
      return (
        <AnimatedDisclosure
          label={
            <span>
              {pending ? (
                <span className="inline-flex items-center gap-1 text-xs text-attention-foreground">
                  <requestKinds.permission.icon className="size-3" aria-hidden="true" />
                  {t.conversation.waitingApproval}
                </span>
              ) : outcome === t.needsYou.permissionFailed ? (
                outcome
              ) : decision?.type === "permission" &&
                decision.decision.outcome === "selected" &&
                ["allow_once", "allow_always"].includes(decision.decision.kind) ? (
                stint.stage === "implement" ? (
                  t.conversation.planImplementApproved
                ) : (
                  t.conversation.planDocumentsApproved
                )
              ) : decision?.type === "permission" && decision.decision.outcome === "selected" ? (
                t.conversation.approvalDecline
              ) : (
                outcome
              )}
            </span>
          }
        >
          <Disclosure label={t.conversation.agentWording}>
            <p>{subject}</p>
            {event.options.map((option) => (
              <p key={option.optionId}>{option.name}</p>
            ))}
          </Disclosure>
          <PermissionDetails details={event.details} />
        </AnimatedDisclosure>
      );
    const kind = attachedTool?.kind ?? event.kind;
    const Icon =
      kind === "execute"
        ? Terminal
        : kind === "read"
          ? Eye
          : ["edit", "delete", "move"].includes(kind ?? "")
            ? FilePenLine
            : Wrench;
    return (
      <div
        ref={row}
        data-permission-id={pending ? identity : undefined}
        className="min-w-0 py-1 text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height)"
      >
        {pending ? (
          <div className="flex min-w-0 items-start gap-2">
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <ApprovalText text={subject} label={event.title ?? t.stints.permissionRequested} />
          </div>
        ) : (
          <p role="status" className="text-muted-foreground">
            {subject} · {outcome}
          </p>
        )}
        {pending ? (
          <div className="ms-6">
            <PermissionAnswer
              timeline
              notify={false}
              showContext={false}
              stintId={stint.id}
              request={pending}
              profile={profile}
            />
          </div>
        ) : null}
      </div>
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
  briefStage,
  briefIntent,
}: {
  stint: Stint;
  replay?: boolean;
  profile?: AgentProfile;
  conversation?: boolean;
  briefStage?: string;
  briefIntent?: string;
}) {
  const { t } = useLanguage();
  const reduced = useReducedMotionSafe();
  const briefText =
    stint.brief?.prompt ||
    [
      stint.brief?.skill,
      ...(stint.brief?.pointers?.map((pointer) => pointer.path) ?? []),
      ...(stint.brief?.changedPaths ?? []),
      stint.brief?.lastHandoff?.stoppedAt,
      stint.brief?.lastHandoff?.unresolved,
      stint.brief?.lastHandoff?.nextStep,
    ]
      .filter(Boolean)
      .join("\n");
  const briefRequest =
    /^What the developer asked for:\s*\n([\s\S]*?)(?=\n\n(?:Work item folder:|Read first:)|(?![\s\S]))/m
      .exec(briefText)?.[1]
      ?.trim() ||
    briefIntent?.trim() ||
    briefText
      .split("\n")
      .find((line) => line.trim() && !line.trim().startsWith("/"))
      ?.trim();
  const ids = stint.events.filter((event) => event.type === "message").map((event) => event.id);
  const known = useRef(new Set(ids));
  const arriving = new Set(newlyArrived(known.current, ids));
  for (const id of ids) known.current.add(id);
  const waitingForPermission = pendingStintPermissions(stint).length > 0;
  const waitingForQuestion = pendingStintQuestions(stint).length > 0;
  const handoffMessages = new Set<StintEvent>();
  let collectingHandoff = false;
  for (const entry of stint.events) {
    if (entry.type === "conversation_state") collectingHandoff = entry.state === "finishing";
    else if (entry.type === "developer_message") collectingHandoff = false;
    else if (entry.type === "message" && collectingHandoff) handoffMessages.add(entry);
  }
  const renderEvent = (
    event: StintEvent,
    index: number,
    _afterWork = false,
    attachedTool?: Extract<StintEvent, { type: "tool_call" }>,
    showMessageMeta = false,
  ) => {
    if (
      conversation &&
      event.type === "developer_message" &&
      (event.delivery === "withdrawn" ||
        (event.delivery === "queued" && stint.status === "running"))
    )
      return null;
    if (event.type === "plan") {
      const occurrences = new Map<string, number>();
      const completed = event.entries.filter((entry) => entry.status === "completed").length;
      const current =
        event.entries.find((entry) => entry.status === "in_progress") ??
        event.entries.find((entry) => entry.status === "pending") ??
        event.entries.at(-1);
      const variedPriority = new Set(event.entries.map((task) => task.priority)).size > 1;
      const card = (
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
                    <span className="mr-2">{t.timeline.priority[entry.priority]}</span>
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
      );
      return conversation ? (
        <AnimatedDisclosure
          key={event.id}
          label={
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <ListChecks className="size-4 shrink-0" aria-hidden="true" />
              <span
                className="truncate"
                data-truncate
                title={`${t.timeline.tasks(completed, event.entries.length)}${current ? ` · ${current.content}` : ""}`}
              >
                {t.timeline.tasks(completed, event.entries.length)}
                {current ? ` · ${current.content}` : ""}
              </span>
            </span>
          }
        >
          <section
            aria-label={t.stints.stintPlan}
            className="ml-6 min-w-0 py-1 text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height) text-muted-foreground"
          >
            <ol className="space-y-1">
              {event.entries.map((entry) => {
                const occurrence = (occurrences.get(entry.content) ?? 0) + 1;
                occurrences.set(entry.content, occurrence);
                const Icon =
                  entry.status === "completed"
                    ? CircleCheck
                    : entry.status === "in_progress"
                      ? LoaderCircle
                      : Circle;
                return (
                  <li
                    key={`${entry.content}:${occurrence}`}
                    className="flex min-w-0 items-start gap-2"
                  >
                    <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span className="min-w-0 break-words">{entry.content}</span>
                    <span className="sr-only">{t.stints.progress[entry.status]}</span>
                    {variedPriority && (
                      <small className="ml-auto shrink-0">
                        {t.timeline.priority[entry.priority]}
                      </small>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        </AnimatedDisclosure>
      ) : (
        card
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
    if (
      conversation &&
      event.type === "permission_request" &&
      permissionPlanDetails(event.details) !== undefined
    ) {
      const position = stint.events.indexOf(event);
      const previous = [...stint.events.slice(0, position)]
        .reverse()
        .find((entry) => entry.type !== "other" && entry.type !== "permission_delivery");
      const accepted =
        stint.events.some(
          (entry) =>
            entry.type === "permission" &&
            entry.requestId === event.requestId &&
            entry.decision.outcome === "selected" &&
            ["allow_once", "allow_always"].includes(entry.decision.kind),
        ) &&
        !stint.events.some(
          (entry) =>
            entry.type === "permission_delivery" &&
            entry.requestId === event.requestId &&
            entry.outcome === "failed",
        );
      if (previous?.type === "message" && accepted) return null;
    }
    const messagePosition = event.type === "message" ? stint.events.indexOf(event) : -1;
    if (conversation && event.type === "message") {
      const next = stint.events
        .slice(messagePosition + 1)
        .find((entry) => entry.type !== "other" && entry.type !== "permission_delivery");
      const accepted =
        next?.type === "permission_request" &&
        permissionPlanDetails(next.details) !== undefined &&
        stint.events.some(
          (entry) =>
            entry.type === "permission" &&
            entry.requestId === next.requestId &&
            entry.decision.outcome === "selected" &&
            ["allow_once", "allow_always"].includes(entry.decision.kind),
        ) &&
        !stint.events.some(
          (entry) =>
            entry.type === "permission_delivery" &&
            entry.requestId === next.requestId &&
            entry.outcome === "failed",
        );
      if (accepted) {
        return (
          <AnimatedDisclosure
            key={`accepted-plan:${event.id}`}
            label={
              stint.stage === "implement"
                ? t.conversation.planImplementApproved
                : t.conversation.planDocumentsApproved
            }
          >
            <Markdown className="text-base leading-relaxed [&_:not(pre)>code]:text-sm">
              {event.text}
            </Markdown>
            {next?.type === "permission_request" && (
              <Disclosure label={t.conversation.agentWording}>
                <p>{next.title}</p>
                {next.options.map((option) => (
                  <p key={option.optionId}>{option.name}</p>
                ))}
              </Disclosure>
            )}
          </AnimatedDisclosure>
        );
      }
    }
    const streaming =
      event.type === "message" &&
      !replay &&
      stint.status === "running" &&
      !stint.waiting &&
      !stint.finishing &&
      !stint.events
        .slice(messagePosition + 1)
        .some(
          (entry) =>
            entry.type !== "reply_delivery" &&
            entry.type !== "permission_delivery" &&
            !(entry.type === "developer_message" && entry.delivery === "queued"),
        );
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
        className={`stint-event group/message min-w-0 focus:outline focus:outline-2 focus:outline-ring [overflow-wrap:anywhere] stint-event-${event.type} ${conversation && event.type === "message" ? "py-(--conversation-message-padding)" : conversation ? "" : "border-b border-border py-3"}`}
        key={`${event.type}:${key}`}
      >
        {(event.type === "message" || event.type === "thought") && (
          <div className={conversation && event.type === "message" ? "relative" : undefined}>
            {event.type === "thought" && <small>{t.stints.agentThought}</small>}
            <Markdown
              streaming={streaming}
              className={
                event.type === "thought"
                  ? "text-muted-foreground"
                  : conversation
                    ? "text-base leading-relaxed [&_:not(pre)>code]:text-sm [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_li+li]:mt-(--conversation-list-gap)"
                    : undefined
              }
            >
              {event.type === "message"
                ? (() => {
                    const recorded =
                      stint.handoff &&
                      [
                        ["Where I stopped", stint.handoff.stoppedAt],
                        ["Unresolved", stint.handoff.unresolved],
                        ["Suggested next", stint.handoff.nextStep],
                      ].some(
                        ([heading, section]) =>
                          event.text.includes(`## ${heading}`) && event.text.includes(section),
                      );
                    const text = renderCoreText(event.message, event.text, t);
                    return handoffMessages.has(event) || recorded
                      ? localizeHandoffHeadings(text, t.stints)
                      : text;
                  })()
                : event.text}
            </Markdown>
            {conversation && event.type === "message" && showMessageMeta && (
              <CopyMessage text={renderCoreText(event.message, event.text, t)} at={event.at} />
            )}
          </div>
        )}
        {event.type === "developer_message" && (
          <div
            className={`ml-auto w-fit max-w-[80%] rounded-2xl bg-muted px-4 py-3 ${conversation ? "text-base" : "text-sm"}`}
          >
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
                      : event.delivery === "withdrawn"
                        ? t.conversation.withdrawn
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
            attachedTool={attachedTool}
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
          <p
            className={
              conversation
                ? "text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height) text-muted-foreground"
                : undefined
            }
          >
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
      {!conversation && stint.brief.language && (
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
          <>
            {briefText && (
              <details className="group/brief ml-auto mb-4 w-fit max-w-[80%] rounded-2xl bg-muted px-4 py-3 text-base">
                <summary className="cursor-pointer list-none focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <span className="sr-only">{t.conversation.developer}: </span>
                  <span className="block font-medium">
                    {stint.kind === "fix"
                      ? t.conversation.fixBrief
                      : t.conversation.stageBrief(briefStage ?? stint.stage)}
                  </span>
                  {briefRequest && (
                    <span className="line-clamp-3 whitespace-pre-wrap group-open/brief:hidden">
                      {briefRequest}
                    </span>
                  )}
                  <span className="text-muted-foreground group-open/brief:hidden">
                    {t.conversation.showBrief}
                  </span>
                  <span className="hidden text-muted-foreground group-open/brief:inline">
                    {t.conversation.hideBrief}
                  </span>
                </summary>
                <Markdown className="text-base leading-relaxed [&_:not(pre)>code]:text-sm">
                  {briefText}
                </Markdown>
              </details>
            )}
            <Timeline stint={stint} profile={profile} renderEvent={renderEvent} replay={replay} />
          </>
        ) : (
          stint.events.map((event, index) => renderEvent(event, index))
        )}
        {stint.error && stint.recovery?.state !== "fallback" && (
          <p role="alert" className="warning text-attention-foreground">
            {renderCoreText(stint.errorMessage, stint.error, t)}
          </p>
        )}
      </div>
      {!conversation && (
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
