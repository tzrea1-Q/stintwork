// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from "react";
import { CoreTextError, readResponseJson, useErrorText } from "../../i18n/language";
import { Button } from "../../ui/Button";
import type { DrawerState } from "../useDrawerState";

export function RestoreWorktreeCard({ state }: { state: Pick<DrawerState, "item" | "t"> }) {
  const { item, t } = state;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useErrorText();
  const button = useRef<HTMLButtonElement>(null);
  const missing = item.missingWorktree;
  if (!missing) return null;
  async function restore() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/restore-worktree`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      if (!response.ok)
        throw new CoreTextError(await readResponseJson(response), t.conversation.actionFailed);
      window.dispatchEvent(new Event("stintwork:refresh-project"));
    } catch (failure) {
      setError(failure instanceof Error ? failure : new Error(t.conversation.actionFailed));
      requestAnimationFrame(() => button.current?.focus());
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label={t.conversation.requests} data-request-section className="mt-auto">
      <div
        data-restore-worktree
        className="flex min-w-0 flex-col gap-3 rounded-xl border border-input bg-background px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-sm font-medium text-foreground">
            {t.conversation.missingWorktree.description}
          </p>
          <p className="text-xs text-muted-foreground">
            {t.conversation.missingWorktree.details(
              `stintwork/${item.slug}`,
              missing.ownCommits,
              missing.behind,
            )}
          </p>
          {error && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
        <Button
          ref={button}
          type="button"
          size="sm"
          variant="primary"
          className="shrink-0"
          disabled={busy}
          onClick={() => void restore()}
        >
          {busy ? t.conversation.missingWorktree.busy : t.conversation.missingWorktree.action}
        </Button>
      </div>
    </section>
  );
}
