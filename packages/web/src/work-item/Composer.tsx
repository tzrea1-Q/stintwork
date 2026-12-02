// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPrimaryActions.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { pendingStintPermissions, type Stint } from "@stintwork/core";
import { ArrowUp, LoaderCircle, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "../i18n/language";
import { Button } from "../ui/Button";
import { Textarea } from "../ui/Textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/Tooltip";

export function Composer({
  stint,
  agent,
  mode = "plain",
}: {
  stint: Stint;
  agent: string;
  mode?: "plain" | "reply" | "finish";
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
  const [error, setError] = useState("");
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
      stint.waiting ||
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
        headers: { "Idempotency-Key": stopId.current },
      });
      if (!response.ok) throw new Error();
      if (attempt === stopAttempt.current) stopState("landed");
    } catch {
      if (attempt === stopAttempt.current) {
        setError(t.conversation.actionFailed);
        stopState("timedOut");
      }
    }
  }
  const sending = useRef(false);
  const key = useRef(saved.current);
  const permission = pendingStintPermissions(stint).length > 0;
  const queued = stint.events.some(
    (event) => event.type === "developer_message" && event.delivery === "queued",
  );
  const closed = finishing || stint.finishing;
  const reason =
    finishing || stint.finishing
      ? t.conversation.finishing
      : queued
        ? t.conversation.repliesQueued
        : permission
          ? t.conversation.permissionPending
          : !stint.waiting
            ? t.conversation.working
            : "";
  const showStop = !stint.waiting || stopPhase === "pending" || stopPhase === "timedOut";
  const actionLabel = showStop
    ? stopPhase === "pending"
      ? t.conversation.stoppingTurn
      : stopPhase === "timedOut"
        ? t.conversation.retryStop
        : t.conversation.stopTurn
    : t.conversation.send;
  async function act(action: "replies" | "finish") {
    if (
      sending.current ||
      stopPhaseRef.current === "landed" ||
      closed ||
      (action === "finish" && reason) ||
      (action === "replies" && !text.trim())
    )
      return;
    sending.current = true;
    setPending(true);
    setError("");
    if (action === "finish") setFinishing(true);
    if (action === "replies" && key.current?.text !== text)
      key.current = { text, id: crypto.randomUUID() };
    if (action === "replies") {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(key.current));
      } catch {
        /* Storage may be unavailable. */
      }
    }
    try {
      const response = await fetch(`/api/stints/${encodeURIComponent(stint.id)}/${action}`, {
        method: "POST",
        ...(action === "replies"
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(key.current) }
          : {}),
      });
      if (!response.ok) throw new Error();
      if (action === "replies") {
        setText("");
        key.current = undefined;
        saved.current = undefined;
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          /* Storage may be unavailable. */
        }
      }
    } catch {
      setError(t.conversation.actionFailed);
      if (action === "finish") setFinishing(false);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  return (
    <fieldset
      aria-label={mode === "finish" ? t.conversation.finish : t.conversation.reply}
      data-request-actions={mode === "plain" ? undefined : ""}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !stint.waiting && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          void interrupt();
        }
      }}
      className={
        mode === "plain"
          ? "min-w-0 w-full space-y-2 rounded-xl border border-input bg-card p-2"
          : "sticky bottom-0 z-10 min-w-0 w-full space-y-2 border-t border-border bg-card py-2"
      }
    >
      {mode !== "finish" && !finishing && !stint.finishing && (
        <div className="flex min-w-0 items-end gap-2">
          <Textarea
            aria-label={t.conversation.reply}
            placeholder={
              permission
                ? t.conversation.permissionReplyPlaceholder
                : t.conversation.replyPlaceholder(agent)
            }
            rows={1}
            className="field-sizing-content max-h-44 min-h-10 resize-none border-0 text-sm leading-5 shadow-none"
            value={text}
            disabled={!!closed || pending}
            onChange={(event) => {
              const next = event.target.value;
              setText(next);
              if (key.current?.text !== next) key.current = { text: next, id: crypto.randomUUID() };
              try {
                sessionStorage.setItem(storageKey, JSON.stringify(key.current));
              } catch {
                /* Storage may be unavailable. */
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void act("replies");
              }
            }}
          />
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
                    (stint.waiting && !text.trim())
                  }
                  onClick={() => {
                    if (!stint.waiting || stopPhase === "timedOut") void interrupt();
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
      )}
      {error && <p role="alert">{error}</p>}
      {queued && (stopPhase === "pending" || stopPhase === "timedOut") && (
        <p role="status" className="text-xs text-muted-foreground">
          {t.conversation.sendsAfterStop}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-muted-foreground" role={reason ? "status" : undefined}>
          {reason === t.conversation.working ? "" : reason || t.conversation.replyShortcut}
        </p>
        {mode === "finish" && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!!reason || pending}
            onClick={() => void act("finish")}
          >
            {t.conversation.finish}
          </Button>
        )}
      </div>
    </fieldset>
  );
}
