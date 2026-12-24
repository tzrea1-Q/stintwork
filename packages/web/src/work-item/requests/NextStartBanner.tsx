// SPDX-License-Identifier: Apache-2.0
import type { AgentSelection } from "@stintwork/core";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { agentName } from "../../agent-name";
import { PreparationDetails } from "../../BriefPreview";
import { eventError } from "../../i18n/language";
import { stageName } from "../../i18n/workflow-names";
import { Button } from "../../ui/Button";
import { RecordedTicketScope } from "./TicketScopeChoice";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";

export function NextStartBanner({ state }: { state: DrawerState }) {
  const { item, workflow, t } = state;
  const intent = item.nextStart;
  const [retrying, setRetrying] = useState(false);
  const [preparation, setPreparation] = useState<AgentSelection | null>(null);
  const action = useRef<HTMLButtonElement>(null);
  const labels = t.conversation.nextStart;
  const [refusal, setRefusal] = useState<keyof typeof labels & (`retry${string}` | "copyFailed")>();
  const [detail, setDetail] = useState("");
  const [copied, setCopied] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Clear retry feedback when the server records a new state or attempt.
  useEffect(() => {
    setRetrying(false);
    setRefusal(undefined);
    setDetail("");
    setPreparation(null);
  }, [intent?.state, intent?.attempts.length, intent?.lastFailure?.code]);
  useEffect(() => {
    if (!retrying && (preparation || refusal)) action.current?.focus({ preventScroll: true });
  }, [preparation, refusal, retrying]);
  if (!intent || !["starting", "ready", "blocked", "failed", "uncertain"].includes(intent.state))
    return null;
  const attempt = intent.attempts.at(-1)?.id;
  const recorded = item.stints?.find((stint) => stint.id === attempt);
  if (
    (intent.state === "starting" || intent.state === "ready") &&
    attempt &&
    (item.activeStint?.id === attempt || recorded)
  )
    return null;
  const paused =
    item.sequence?.state === "paused" && item.sequence.reason === "start-failed"
      ? item.sequence
      : undefined;
  const stage = workflow.stages.find((entry) => entry.id === intent.targetStage);
  const name = stage ? stageName(workflow, stage, t) : intent.targetStage;
  const agent = agentName(intent.agent, state.agents);
  const profile = state.agents.find((entry) => entry.id === intent.agent);
  const code = intent.lastFailure?.code;
  const working = intent.state === "starting" || intent.state === "ready" || retrying;
  const diagnostic =
    recorded?.status === "preparation-failed" && recorded.error
      ? eventError(recorded.errorMessage, recorded.error, t)
      : null;
  const reason =
    intent.state === "uncertain"
      ? labels.uncertain
      : code === "login-required"
        ? labels.login
        : code === "agent-not-prepared"
          ? labels.notPrepared
          : code === "agent-unavailable"
            ? labels.unavailable
            : code === "preparation-failed"
              ? labels.preparationFailed
              : code === "approval-stale"
                ? labels.stale
                : code === "checkpoint-moved"
                  ? labels.checkpointMoved
                  : labels.startFailed;
  const command =
    code === "login-required"
      ? profile?.capabilities?.authenticationRequired?.loginCommand
      : undefined;
  async function retry() {
    setRetrying(true);
    setRefusal(undefined);
    setDetail("");
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/${paused && !item.activeStint ? "sequence/resume" : "next-start/retry"}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Stintwork-Start": encodeURIComponent(JSON.stringify([intent?.startId, attempt])),
          },
          body: JSON.stringify(preparation ? { confirm: true, preparation } : {}),
        },
      );
      if (!response.ok) {
        const body = await response.json();
        if (
          response.status === 409 &&
          body.code === "agent-not-prepared" &&
          body.preparation &&
          typeof body.preparation === "object"
        ) {
          setPreparation(body.preparation);
          setRetrying(false);
          return;
        }
        if (typeof body.reason === "string") setDetail(body.reason);
        setRefusal(
          body.code === "approval-stale"
            ? "retryStale"
            : body.code === "attempt-active-or-unknown"
              ? "retryActive"
              : body.code === "intent-not-retryable"
                ? "retryNotRetryable"
                : body.code === "intent-not-found"
                  ? "retryMissing"
                  : body.code === "intent-changed-or-owned"
                    ? "retryChanged"
                    : body.code === "invalid-retry" || body.code === "origin-mismatch"
                      ? "retryInvalid"
                      : "retryFailed",
        );
        setRetrying(false);
      }
    } catch {
      setRefusal("retryFailed");
      setRetrying(false);
    }
  }
  async function copyCommand() {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      setRefusal("copyFailed");
    }
  }
  const banner = (
    <ComposerBanner.Root
      variant={working ? "default" : "error"}
      detached={!item.activeStint}
      density="spacious"
      role="status"
      aria-live="polite"
    >
      <ComposerBanner.Row layout="approval">
        <ComposerBanner.Icon>
          {working ? <LoaderCircle className="animate-spin" /> : <CircleAlert />}
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="flex-col items-start gap-1">
          <span className="text-base font-medium text-foreground">
            {paused && !working
              ? `${item.activeStint ? t.conversation.sequence.ticketPaused : t.conversation.sequence.pausedTitle} · ${agent}`
              : intent.kind === "fix"
                ? working
                  ? labels.startingFix(intent.findingIds?.length ?? 0, agent)
                  : labels.failedFix(intent.findingIds?.length ?? 0, agent)
                : working
                  ? labels.starting(name, agent)
                  : labels.failed(name, agent)}
          </span>
          {paused && <RecordedTicketScope state={state} />}
          {paused && !working && (
            <span>
              {t.conversation.sequence.startFailed(String(paused.ticket).padStart(2, "0"))}
            </span>
          )}
          <span className="break-all">
            {intent.settings.model && `${intent.settings.model} · `}
            {t.stints.permissionLevels[intent.settings.permissionLevel]}
          </span>
          {!working && <span className="whitespace-pre-wrap break-words">{reason}</span>}
          {!working && command && (
            <span className="flex flex-wrap items-center gap-2">
              <code className="break-all">{command}</code>
              <Button size="sm" variant="ghost" onClick={() => void copyCommand()}>
                {copied ? labels.copied : labels.copy}
              </Button>
            </span>
          )}
          {refusal && (
            <span role="alert" className="whitespace-pre-wrap break-words">
              {labels[refusal]}
              {detail && ` ${eventError(undefined, detail, t)}`}
            </span>
          )}
        </ComposerBanner.Content>
        {!working &&
          code !== "approval-stale" &&
          code !== "checkpoint-moved" &&
          refusal !== "retryStale" &&
          refusal !== "retryMissing" &&
          refusal !== "retryNotRetryable" &&
          refusal !== "retryChanged" && (
            <ComposerBanner.Actions>
              <Button ref={action} size="sm" variant="primary" onClick={() => void retry()}>
                {code === "agent-not-prepared" ? t.stints.preparation.confirm : labels.retry}
              </Button>
            </ComposerBanner.Actions>
          )}
      </ComposerBanner.Row>
      {!working && diagnostic && diagnostic !== reason && (
        <p className="mt-2 whitespace-pre-wrap wrap-anywhere">{diagnostic}</p>
      )}
      {!working && preparation && (
        <div className="mt-3 space-y-2">
          <PreparationDetails
            selection={preparation}
            agent={{ id: intent.agent, displayName: agent }}
            t={t}
          />
        </div>
      )}
    </ComposerBanner.Root>
  );
  return item.activeStint ? (
    <ComposerBanner.Attachment>{banner}</ComposerBanner.Attachment>
  ) : (
    banner
  );
}
