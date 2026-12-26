// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from "react";
import { CoreTextError, readResponseJson, useErrorText } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { ComposerBanner } from "../ComposerBanner";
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
      <ComposerBanner.Root detached density="spacious">
        <div className="flex flex-col items-start gap-2 p-3 [overflow-wrap:anywhere]">
          <p>{t.conversation.missingWorktree.description}</p>
          <p className="text-sm text-muted-foreground">
            {t.conversation.missingWorktree.details(
              `stintwork/${item.slug}`,
              missing.ownCommits,
              missing.behind,
            )}
          </p>
          {error && <p role="alert">{error}</p>}
          <Button ref={button} type="button" disabled={busy} onClick={() => void restore()}>
            {busy ? t.conversation.missingWorktree.busy : t.conversation.missingWorktree.action}
          </Button>
        </div>
      </ComposerBanner.Root>
    </section>
  );
}
