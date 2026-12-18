// SPDX-License-Identifier: Apache-2.0
import type { AgentSelection } from "@stintwork/core";
import { PreparationDetails } from "../../BriefPreview";
import { useEffect, useRef, useState } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { agentName } from "../../agent-name";
import { stageName } from "../../i18n/workflow-names";
import { Button } from "../../ui/Button";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";
import { ticketNumber } from "./TicketScopeChoice";

export function NextStartBanner({ state }: { state: DrawerState }) {
  const { item, workflow, t } = state;
  const intent = item.nextStart;
  const [retrying, setRetrying] = useState(false);
  const [preparation, setPreparation] = useState<AgentSelection | null>(null);
  const action = useRef<HTMLButtonElement>(null);
  const [refusal, setRefusal] = useState("");
  const [copied, setCopied] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Clear retry feedback when the server records a new state or attempt.
  useEffect(() => {
    setRetrying(false);
    setRefusal("");
    setPreparation(null);
  }, [intent?.state, intent?.attempts.length, intent?.lastFailure?.code]);
  useEffect(() => {
    if (preparation && !retrying) action.current?.focus();
  }, [preparation, retrying]);
  if (!intent || !["starting", "ready", "blocked", "failed", "uncertain"].includes(intent.state))
    return null;
  const attempt = intent.attempts.at(-1)?.id;
  if (
    (intent.state === "starting" || intent.state === "ready") &&
    attempt &&
    (item.activeStint?.id === attempt ||
      item.stints?.some((stint) => stint.id === attempt && stint.status !== "preparation-failed"))
  )
    return null;
  const labels = t.conversation.nextStart;
  const stage = workflow.stages.find((entry) => entry.id === intent.targetStage);
  const name = stage ? stageName(workflow, stage, t) : intent.targetStage;
  const agent = agentName(intent.agent, state.agents);
  const profile = state.agents.find((entry) => entry.id === intent.agent);
  const code = intent.lastFailure?.code;
  const working = intent.state === "starting" || intent.state === "ready" || retrying;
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
    setRefusal("");
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/next-start/retry`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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
        setRefusal(
          body.code === "approval-stale"
            ? labels.retryStale
            : body.code === "attempt-active-or-unknown"
              ? labels.retryActive
              : body.code === "intent-not-retryable"
                ? labels.retryNotRetryable
                : body.code === "intent-not-found"
                  ? labels.retryMissing
                  : body.code === "intent-changed-or-owned"
                    ? labels.retryChanged
                    : body.code === "invalid-retry" || body.code === "origin-mismatch"
                      ? labels.retryInvalid
                      : labels.retryFailed,
        );
        setRetrying(false);
      }
    } catch {
      setRefusal(labels.retryFailed);
      setRetrying(false);
    }
  }
  async function copyCommand() {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      setRefusal(labels.copyFailed);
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
            {item.sequence?.state === "paused" &&
            item.sequence.reason === "start-failed" &&
            !working
              ? t.conversation.sequence.startFailed(ticketNumber(item.sequence.ticket))
              : intent.kind === "fix"
                ? working
                  ? labels.startingFix(intent.findingIds?.length ?? 0, agent)
                  : labels.failedFix(intent.findingIds?.length ?? 0, agent)
                : working
                  ? labels.starting(name, agent)
                  : labels.failed(name, agent)}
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
              {refusal}
            </span>
          )}
        </ComposerBanner.Content>
        {!working &&
          code !== "approval-stale" &&
          code !== "checkpoint-moved" &&
          refusal !== labels.retryStale && (
            <ComposerBanner.Actions>
              <Button ref={action} size="sm" variant="primary" onClick={() => void retry()}>
                {code === "agent-not-prepared" ? t.stints.preparation.confirm : labels.retry}
              </Button>
            </ComposerBanner.Actions>
          )}
      </ComposerBanner.Row>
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
