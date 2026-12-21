// SPDX-License-Identifier: Apache-2.0
import { stageAgent } from "@stintwork/core";
import { GitMerge } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { agentName } from "../../agent-name";
import { CoreTextError, readResponseJson, useErrorText } from "../../i18n/language";
import { AgentIcon } from "../../ui/AgentIcon";
import { Button } from "../../ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/Dialog";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";

export function ConflictMergeRequest({ state, pager }: { state: DrawerState; pager?: ReactNode }) {
  const { item, t } = state;
  const discardRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useErrorText();
  const merge = item.conflictMerge;
  if (!merge) return null;
  const agent =
    item.conflictResolutionAgent ??
    item.nextStart?.agent ??
    item.stints.find((stint) => stint.cause?.mergeConflicts)?.agent ??
    (item.stage
      ? stageAgent(item, item.stage, state.agents, state.workflows)
      : state.workflow.defaultAgent);
  const name = agentName(agent, state.agents);
  async function act(action: "continue" | "discard") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/conflict-merge/${action}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      const result = await readResponseJson(response);
      if (!response.ok) throw new CoreTextError(result, t.conversation.actionFailed);
      setConfirm(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause : t.conversation.actionFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ComposerBanner.Root
      detached
      density="spacious"
      variant="warning"
      role="region"
      aria-label={t.review.ship.conflicts}
      className="my-2 [overflow-wrap:anywhere]"
    >
      <ComposerBanner.Row layout="approval">
        <ComposerBanner.Icon>
          <GitMerge />
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="flex-col items-start gap-1">
          <h3 className="text-base font-semibold">{t.review.ship.conflicts}</h3>
          <span>
            {merge.unresolved.length
              ? t.review.ship.conflictRemainingCount(merge.unresolved.length)
              : t.review.ship.conflictResolved}
          </span>
        </ComposerBanner.Content>
        <ComposerBanner.Actions data-request-actions>
          {pager}
          <Button
            ref={discardRef}
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            {t.review.ship.conflictDiscard}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() => void act("continue")}
          >
            <AgentIcon agent={agent} name={name} />
            {t.review.ship.conflictContinue(name)}
          </Button>
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
      <div className="min-w-0 ps-8 space-y-2">
        {merge.unresolved.length > 0 && (
          <ul className="max-h-40 overflow-y-auto">
            {merge.unresolved.map((path) => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <Dialog
        open={confirm}
        onOpenChange={(open) => {
          if (!busy) setConfirm(open);
        }}
      >
        <DialogContent returnFocusRef={discardRef} className="[overflow-wrap:anywhere] [&_p]:my-3">
          <DialogTitle className="text-lg font-medium">{t.review.ship.conflictDiscard}</DialogTitle>
          <DialogDescription>{t.review.ship.conflictDiscardWarning}</DialogDescription>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              {t.review.ship.cancel}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => void act("discard")}
            >
              {t.review.ship.conflictDiscard}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </ComposerBanner.Root>
  );
}
