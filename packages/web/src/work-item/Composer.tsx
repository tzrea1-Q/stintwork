// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPrimaryActions.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerFooterControls.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerModelEffort.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/QueuedRunsControl.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useQueuedRunEdit.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/queuedMessageEdit.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  type AgentProfile,
  isPermissionLevel,
  pendingStintPermissions,
  pendingStintQuestions,
  permissionPlanDetails,
  type Stint,
  type StintSetting,
  stintConfigOptions,
  stintSettings,
} from "@stintwork/core";
import { ArrowUp, LoaderCircle, Pencil, Square, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CoreTextError, renderCoreText, useErrorText, useLanguage } from "../i18n/language";
import { Button } from "../ui/Button";
import { Textarea } from "../ui/Textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/Tooltip";
import { ModelPicker, PermissionMenu } from "./ModelPicker";
import { attemptHeaders, postReply } from "./reply";
import { usePermissionAnswer } from "./timeline/usePermissionAnswer";

export function Composer({
  stint,
  agent,
  agents = [],
  mode = "plain",
  question,
  requestKind,
  permissionRequest,
  attention = false,
  recoveryBlocked = false,
  onOptimisticReply,
  acceptRef,
}: {
  acceptRef?: React.MutableRefObject<((text: string) => void) | undefined>;
  stint: Stint;
  agent: string;
  agents?: readonly AgentProfile[];
  recoveryBlocked?: boolean;
  mode?: "plain" | "reply" | "finish";
  question?: {
    form: string;
    ready: boolean;
    input?: {
      value: string;
      disabled: boolean;
      placeholder: string;
      change: (value: string) => void;
    };
  };
  permissionRequest?: ReturnType<typeof pendingStintPermissions>[number] | null;
  requestKind?: "plan" | "permission" | "question";
  attention?: boolean;
  onOptimisticReply?: (
    reply: { stintId: string; id: string; text: string },
    rejected?: boolean,
  ) => void;
}) {
  const { t } = useLanguage();
  const storageKey = `stintwork.reply.${stint.id}`;
  const saved = useRef<{ text: string; id: string }>();
  if (!saved.current) {
    try {
      const value = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      if (value && typeof value.id === "string" && typeof value.text === "string")
        saved.current = value;
    } catch {
      /* Storage is optional; the server still deduplicates retried IDs. */
    }
  }
  const [text, setText] = useState(() => saved.current?.text ?? "");
  const [pending, setPending] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useErrorText({
    failed: t.conversation.actionFailed,
    delivered: t.conversation.replyAlreadySent,
    ended: t.conversation.replyEnded,
    finishing: t.conversation.replyFinishing,
    duplicate: t.conversation.replyDuplicate,
  });
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [settingsPending, setSettingsPending] = useState(false);
  const settings = stintSettings(stint.events, stint.brief.permissionLevel ?? "edit-freely");
  const configOptions = stintConfigOptions(stint.events);
  const selectedLevel = settings.pending.permissionLevel ?? settings.applied.permissionLevel;
  const level = isPermissionLevel(selectedLevel) ? selectedLevel : "edit-freely";
  async function changeSetting(setting: StintSetting, value: string) {
    if (settingsPending) return;
    setSettingsPending(true);
    setError("");
    try {
      const response = await fetch(`/api/stints/${encodeURIComponent(stint.id)}/settings`, {
        method: "POST",
        headers: { ...attemptHeaders(stint), "Content-Type": "application/json" },
        body: JSON.stringify({ setting, value }),
      });
      if (!response.ok) throw new Error();
    } catch {
      setError({ key: "failed" });
    } finally {
      setSettingsPending(false);
    }
  }
  const [stopPhase, setStopPhase] = useState<null | "pending" | "timedOut" | "landed">(null);
  const stopPhaseRef = useRef(stopPhase);
  const stopId = useRef<string>();
  const stopAttempt = useRef(0);
  const stopState = useCallback((value: typeof stopPhase) => {
    stopPhaseRef.current = value;
    setStopPhase(value);
  }, []);
  useEffect(() => {
    if (stint.waiting && (stopPhase === "pending" || stopPhase === "timedOut")) {
      stopAttempt.current++;
      stopState("landed");
    }
  }, [stint.waiting, stopPhase, stopState]);
  useEffect(() => {
    if (stopPhase === "pending") {
      const timer = setTimeout(() => stopState("timedOut"), 10000);
      return () => clearTimeout(timer);
    }
    if (stopPhase === "landed") {
      const timer = setTimeout(() => {
        stopId.current = undefined;
        stopState(null);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [stopPhase, stopState]);
  async function interrupt() {
    if (
      closed ||
      !canInterrupt ||
      stopPhaseRef.current === "pending" ||
      stopPhaseRef.current === "landed"
    )
      return;
    stopId.current ??= crypto.randomUUID();
    const attempt = ++stopAttempt.current;
    stopState("pending");
    setError("");
    try {
      const response = await fetch(`/api/stints/${encodeURIComponent(stint.id)}/interrupt`, {
        method: "POST",
        headers: { ...attemptHeaders(stint), "Idempotency-Key": stopId.current },
      });
      if (!response.ok) throw new Error();
      if (attempt === stopAttempt.current) stopState("landed");
    } catch {
      if (attempt === stopAttempt.current) {
        setError({ key: "failed" });
        stopState("timedOut");
      }
    }
  }
  const sending = useRef(false);
  const suggestedKey = useRef<{ text: string; id: string }>();
  const declined = useRef<string>();
  const key = useRef(saved.current);
  const permissions = pendingStintPermissions(stint);
  const permission = permissions.length > 0;
  const oldest = permissions[0];
  const selectedPermission =
    permissionRequest !== undefined
      ? (permissionRequest ?? undefined)
      : permissions.find((request) => permissionPlanDetails(request.details) === undefined);
  const redirect = selectedPermission?.binding !== "reconnecting" ? selectedPermission : undefined;
  // Declining and sending are two separate deliveries. A selection change or
  // process replacement must not send a delayed redirect from an old composer.
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reject =
    redirect?.options.find((option) => option.kind === "reject_once") ??
    redirect?.options.find((option) => option.kind === "reject_always");
  const decline = usePermissionAnswer(stint.id, redirect ?? { requestId: "" }, {
    notify: false,
    onError: (reason) => {
      if (!reason) return;
      setError(
        reason instanceof CoreTextError
          ? renderCoreText(reason.reasonMessage, reason.message, t)
          : reason instanceof Error
            ? reason.message
            : reason,
      );
    },
  });
  const canInterrupt = !stint.waiting && !recoveryBlocked;
  const working = canInterrupt && !permission && pendingStintQuestions(stint).length === 0;
  const queued = stint.events.some(
    (event) => event.type === "developer_message" && event.delivery === "queued",
  );
  const messages = stint.events.filter(
    (event): event is Extract<Stint["events"][number], { type: "developer_message" }> =>
      event.type === "developer_message" && event.delivery === "queued",
  );
  const queuedReplies = [
    ...messages.filter((message) => message.priority === "plan-revision").reverse(),
    ...messages.filter((message) => message.priority !== "plan-revision"),
  ];
  const closed = finishing || stint.finishing || recoveryBlocked;
  const reason = recoveryBlocked
    ? ""
    : finishing || stint.finishing
      ? t.conversation.finishing
      : queued
        ? t.conversation.repliesQueued
        : permission
          ? ""
          : working
            ? t.conversation.working
            : "";
  const showStop =
    !recoveryBlocked &&
    ((canInterrupt && (permission || (working && !text.trim()))) ||
      stopPhase === "pending" ||
      stopPhase === "timedOut");
  const actionLabel = showStop
    ? stopPhase === "pending"
      ? t.conversation.stoppingTurn
      : stopPhase === "timedOut"
        ? t.conversation.retryStop
        : t.conversation.stopTurn
    : t.conversation.send;
  function cancelEdit() {
    if (!editing) return;
    setText(editing.draft);
    setEditing(null);
  }
  async function changeQueued(id: string, updatedText?: string) {
    if (sending.current || closed) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/api/stints/${encodeURIComponent(stint.id)}/replies/${encodeURIComponent(id)}`,
        {
          method: updatedText === undefined ? "DELETE" : "PATCH",
          ...(updatedText === undefined
            ? { headers: attemptHeaders(stint) }
            : {
                headers: { ...attemptHeaders(stint), "Content-Type": "application/json" },
                body: JSON.stringify({ text: updatedText }),
              }),
        },
      );
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        if (body && typeof body === "object" && "code" in body && body.code === "reply-delivered") {
          if (editing?.id === id) cancelEdit();
          setError({ key: "delivered" });
        } else setError({ key: "failed" });
        return;
      }
      if (editing?.id === id) cancelEdit();
    } catch {
      setError({ key: "failed" });
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  async function act(action: "replies" | "finish", special?: string) {
    if (
      sending.current ||
      stopPhaseRef.current === "landed" ||
      closed ||
      (special && (!stint.waiting || permission || pendingStintQuestions(stint).length > 0)) ||
      (action === "finish" && (reason || permission)) ||
      (action === "replies" && !(special ?? text).trim())
    )
      return;
    if (action === "replies" && editing && !special) {
      await changeQueued(editing.id, text);
      return;
    }
    sending.current = true;
    setPending(true);
    setError("");
    if (action === "finish") setFinishing(true);
    const redirectKey = redirect && JSON.stringify([redirect.requestId, redirect.attemptId]);
    if (action === "replies" && redirect && declined.current !== redirectKey) {
      if (!reject) {
        setError(t.needsYou.permissionFailed);
        sending.current = false;
        setPending(false);
        return;
      }
      const delivered = await decline.answer(reject.optionId);
      if (!delivered || !mounted.current) {
        sending.current = false;
        setPending(false);
        return;
      }
      declined.current = redirectKey;
    }
    if (action === "replies" && !special && key.current?.text !== text)
      key.current = { text, id: crypto.randomUUID() };
    if (action === "replies" && !special) {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(key.current));
      } catch {
        /* Storage may be unavailable. */
      }
    }
    if (special && suggestedKey.current?.text !== special)
      suggestedKey.current = { text: special, id: crypto.randomUUID() };
    const reply =
      action === "replies"
        ? {
            ...(special ? suggestedKey.current! : key.current!),
            stintId: stint.id,
          }
        : undefined;
    if (reply) {
      if (!special) setText("");
      onOptimisticReply?.(reply);
    }
    let accepted = false;
    try {
      const response =
        action === "replies" && reply
          ? await postReply(stint, { id: reply.id, text: reply.text })
          : await fetch(`/api/stints/${encodeURIComponent(stint.id)}/${action}`, {
              method: "POST",
            });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const code = body && typeof body === "object" && "code" in body ? body.code : undefined;
        const reason =
          body && typeof body === "object" && "reason" in body ? body.reason : undefined;
        const reasonMessage =
          body && typeof body === "object" && "reasonMessage" in body
            ? body.reasonMessage
            : undefined;
        if (typeof reason === "string")
          setError(new CoreTextError({ reason, reasonMessage }, reason));
        else
          setError({
            key:
              code === "ended" || code === "finishing"
                ? code
                : code === "duplicate-id"
                  ? "duplicate"
                  : "failed",
          });
        return;
      }
      accepted = true;
      if (special) suggestedKey.current = undefined;
      if (action === "replies" && !special) {
        setText("");
        key.current = undefined;
        saved.current = undefined;
        try {
          if (JSON.parse(sessionStorage.getItem(storageKey) ?? "null")?.id === reply?.id)
            sessionStorage.removeItem(storageKey);
        } catch {
          /* Storage may be unavailable. */
        }
      }
    } catch {
      setError({ key: "failed" });
    } finally {
      if (reply && !accepted) {
        onOptimisticReply?.(reply, true);
        if (!special) setText(reply.text);
      }
      if (action === "finish" && !accepted) setFinishing(false);
      sending.current = false;
      setPending(false);
    }
  }
  if (acceptRef)
    acceptRef.current = (value) => {
      void act("replies", value);
    };
  return (
    <>
      {queuedReplies.length > 0 && mode !== "finish" && (
        <section
          aria-label={t.conversation.queuedMessages}
          data-queued-replies
          className="relative mx-auto w-full max-w-4xl pb-4"
        >
          <span className="sr-only" aria-live="polite">
            {t.conversation.queuedCount(queuedReplies.length)}
          </span>
          <ol className="flex max-h-48 flex-col items-end gap-3 overflow-y-auto">
            {queuedReplies.map((reply) => (
              <li
                key={reply.id}
                aria-current={editing?.id === reply.id ? "true" : undefined}
                className="group/queued flex w-full flex-col items-end gap-1"
              >
                <p
                  data-queued-bubble
                  className={`max-w-[80%] whitespace-pre-wrap rounded-2xl border border-dashed px-3 py-2 text-sm [overflow-wrap:anywhere] ${editing?.id === reply.id ? "border-primary/60 text-foreground" : "border-muted-foreground/40 text-muted-foreground"}`}
                >
                  {reply.text}
                </p>
                <div
                  data-queued-actions
                  className={`flex items-center gap-0.5 pe-1 text-xs text-muted-foreground transition-opacity duration-(--motion-duration-fade) group-hover/queued:opacity-100 group-focus-within/queued:opacity-100 [@media(pointer:coarse)]:opacity-100 ${editing?.id === reply.id ? "opacity-100" : "opacity-0"}`}
                >
                  {editing?.id === reply.id ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onKeyDown={(event) => {
                        if (
                          event.defaultPrevented ||
                          !event.currentTarget.contains(event.target as Node)
                        )
                          return;
                        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          event.stopPropagation();
                          cancelEdit();
                          inputRef.current?.focus();
                        }
                      }}
                      onClick={() => {
                        cancelEdit();
                        inputRef.current?.focus();
                      }}
                    >
                      {t.conversation.cancelQueuedEdit}
                    </Button>
                  ) : (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6"
                            aria-label={t.conversation.editQueued}
                            disabled={pending || !!closed || !!question}
                            onClick={() => {
                              setEditing({ id: reply.id, draft: editing?.draft ?? text });
                              setText(reply.text);
                              setError("");
                              inputRef.current?.focus();
                            }}
                          >
                            <Pencil aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t.conversation.editQueued}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-6"
                          aria-label={t.conversation.removeQueued}
                          disabled={pending || !!closed}
                          onKeyDown={(event) => {
                            if (
                              event.defaultPrevented ||
                              !event.currentTarget.contains(event.target as Node)
                            )
                              return;
                            if (
                              editing &&
                              event.key === "Escape" &&
                              !event.nativeEvent.isComposing
                            ) {
                              event.preventDefault();
                              event.stopPropagation();
                              cancelEdit();
                              inputRef.current?.focus();
                            }
                          }}
                          onClick={() => void changeQueued(reply.id)}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t.conversation.removeQueued}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      <fieldset
        aria-label={mode === "finish" ? t.conversation.finish : t.conversation.reply}
        data-request-actions={mode === "plain" ? undefined : ""}
        onKeyDown={(event) => {
          if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
          if (event.key === "Escape" && editing && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            cancelEdit();
            inputRef.current?.focus();
            return;
          }
          if (event.key === "Escape" && canInterrupt && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            void interrupt();
          }
        }}
        className={`relative z-10 min-w-0 w-full shrink-0 space-y-2 rounded-xl border bg-card p-2 focus-within:border-ring ${attention ? "border-attention" : "border-input"}`}
      >
        {mode !== "finish" && (
          <Textarea
            ref={inputRef}
            data-composer-reply
            aria-label={t.conversation.reply}
            placeholder={
              question
                ? t.conversation.requestReplyPlaceholder
                : redirect
                  ? t.conversation.declineAndRedirect(agent)
                  : permission && oldest?.binding !== "reconnecting"
                    ? requestKind === "plan" ||
                      (!requestKind && permissionPlanDetails(permissions[0]?.details) !== undefined)
                      ? t.conversation.requestReplyPlaceholder
                      : t.conversation.permissionReplyPlaceholder
                    : t.conversation.replyPlaceholder(agent)
            }
            rows={1}
            className="field-sizing-content max-h-44 min-h-10 resize-none border-0 text-base leading-5 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            value={question ? (question.input?.value ?? "") : text}
            disabled={!!closed || pending || !!question?.input?.disabled}
            onChange={(event) => {
              const next = event.target.value;
              if (question) {
                question.input?.change(next);
                return;
              }
              setText(next);
              if (editing) return;
              if (key.current?.text !== next) key.current = { text: next, id: crypto.randomUUID() };
              try {
                sessionStorage.setItem(storageKey, JSON.stringify(key.current));
              } catch {
                /* Storage may be unavailable. */
              }
            }}
            onKeyDown={(event) => {
              if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node))
                return;
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (question)
                  document
                    .getElementById(question.form)
                    ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
                else void act("replies");
              }
            }}
          />
        )}
        {error && <p role="alert">{error}</p>}
        {reason &&
          reason !== t.conversation.working &&
          (reason !== t.conversation.repliesQueued ||
            mode === "finish" ||
            stopPhase === "pending" ||
            stopPhase === "timedOut") && (
            <p role="status" className="text-xs text-muted-foreground">
              {queued && (stopPhase === "pending" || stopPhase === "timedOut")
                ? t.conversation.sendsAfterStop
                : reason}
            </p>
          )}
        <div className="flex min-w-0 items-center justify-between gap-2" data-composer-footer>
          <div
            className="flex min-w-0 flex-1 items-center justify-end gap-2 text-xs text-muted-foreground"
            data-composer-controls
          >
            <ModelPicker
              agents={agents}
              agentName={agent}
              advertised={configOptions}
              fixedAgent
              disabled={settingsPending || !!closed}
              value={{
                agent: stint.agent,
                permissionLevel: level,
                model: settings.pending.model ?? settings.applied.model,
                reasoning_effort:
                  settings.pending.reasoning_effort ?? settings.applied.reasoning_effort,
                speed: settings.pending.speed ?? settings.applied.speed,
              }}
              onChange={(choice) => {
                if (choice.permissionLevel !== level)
                  void changeSetting("permissionLevel", choice.permissionLevel);
                else if (
                  choice.model &&
                  choice.model !== (settings.pending.model ?? settings.applied.model)
                )
                  void changeSetting("model", choice.model);
                else if (
                  choice.reasoning_effort &&
                  choice.reasoning_effort !==
                    (settings.pending.reasoning_effort ?? settings.applied.reasoning_effort)
                )
                  void changeSetting("reasoning_effort", choice.reasoning_effort);
                else if (
                  choice.speed &&
                  choice.speed !== (settings.pending.speed ?? settings.applied.speed)
                )
                  void changeSetting("speed", choice.speed);
              }}
            />
            <PermissionMenu
              value={level}
              disabled={!!closed}
              onChange={(value) => void changeSetting("permissionLevel", value)}
            />
          </div>
          {mode !== "finish" &&
            (question ? (
              <div className="flex items-center gap-2">
                {canInterrupt && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="danger"
                          aria-label={
                            stopPhase === "pending"
                              ? t.conversation.stoppingTurn
                              : stopPhase === "timedOut"
                                ? t.conversation.retryStop
                                : t.conversation.stopTurn
                          }
                          disabled={!!closed || stopPhase === "pending" || stopPhase === "landed"}
                          onClick={() => void interrupt()}
                        >
                          {stopPhase === "pending" ? (
                            <LoaderCircle className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Square fill="currentColor" aria-hidden="true" />
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t.conversation.stopTurn}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {permission && text.trim() && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="secondary"
                          aria-label={t.conversation.send}
                          disabled={!!closed || pending || stopPhase === "landed"}
                          onClick={() => void act("replies")}
                        >
                          <ArrowUp aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t.conversation.send}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon"
                        variant={showStop ? "danger" : "primary"}
                        aria-label={actionLabel}
                        disabled={
                          !!closed ||
                          pending ||
                          stopPhase === "pending" ||
                          (!showStop && !text.trim())
                        }
                        onClick={() => {
                          if (showStop) void interrupt();
                          else void act("replies");
                        }}
                      >
                        {showStop ? (
                          stopPhase === "pending" ? (
                            <LoaderCircle className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Square fill="currentColor" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUp aria-hidden="true" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{actionLabel}</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            ))}
          {mode === "finish" && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!!reason || permission || pending}
              onClick={() => void act("finish")}
            >
              {t.conversation.finish}
            </Button>
          )}
        </div>
      </fieldset>
    </>
  );
}
