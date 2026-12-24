// SPDX-License-Identifier: Apache-2.0

import type { WorkItemDiff } from "@stintwork/git";
import { X } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CoreTextError, readResponseJson, useErrorText } from "../i18n/language";
import { ReviewDiff } from "../ReviewOverlay";
import { Button } from "../ui/Button";
import { Sheet, SheetContent, SheetTitle } from "../ui/Sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/Tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/Tooltip";
import { SpecTab } from "./SpecTab";
import { TicketsTab } from "./TicketsTab";
import type { DrawerState } from "./useDrawerState";

function Diff({ state }: { state: DrawerState }) {
  const { item, t } = state;
  const [diff, setDiff] = useState<WorkItemDiff | null>(null);
  const [error, setError] = useErrorText();
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: HEAD changes and manual refresh restart the read.
  useEffect(() => {
    const controller = new AbortController();
    setDiff(null);
    setError("");
    void (async () => {
      try {
        const response = await fetch(`/api/work-items/${encodeURIComponent(item.slug)}/diff`, {
          signal: controller.signal,
        });
        const body = await readResponseJson(response);
        if (!response.ok) throw new CoreTextError(body, t.review.diff.readError);
        if (!controller.signal.aborted) setDiff(body);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause : t.review.diff.readError);
      }
    })();
    return () => controller.abort();
  }, [item.slug, item.headCommit, attempt, setError, t.review.diff.readError]);
  return (
    <TabsContent value="diff" className="min-h-0 min-w-0 overflow-auto">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-4 text-xs">
        {diff && (
          <span>
            {t.review.diff.mergeBase}{" "}
            <code title={diff.mergeBase}>{diff.mergeBase.slice(0, 7)}</code> →{" "}
            {t.review.diff.headShort}{" "}
            <code title={diff.headCommit}>{diff.headCommit.slice(0, 7)}</code>
          </span>
        )}
        <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          {t.review.diff.refresh}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="p-4">
          {error}
        </p>
      ) : diff ? (
        <ReviewDiff diff={diff} />
      ) : (
        <p role="status" className="p-4">
          {t.review.diff.reading}
        </p>
      )}
    </TabsContent>
  );
}

export function InspectionPanel({
  state,
  docked,
  open,
  onOpenChange,
  trigger,
}: {
  state: DrawerState;
  docked: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: RefObject<HTMLButtonElement>;
}) {
  const [tab, setTab] = useState("spec");
  const [sheetTop, setSheetTop] = useState<number>();
  useEffect(() => {
    const openSpec = () => {
      setTab("spec");
      onOpenChange(true);
    };
    window.addEventListener("stintwork:open-spec", openSpec);
    return () => window.removeEventListener("stintwork:open-spec", openSpec);
  }, [onOpenChange]);
  const interactedOutside = useRef(false);
  useLayoutEffect(() => {
    if (!open || docked) return;
    interactedOutside.current = false;
    const header = trigger.current?.closest("header");
    if (!header) return;
    const update = () => setSheetTop(Math.max(32, header.getBoundingClientRect().bottom + 16));
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(header);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [docked, open, trigger]);
  const { t } = state;
  function close() {
    onOpenChange(false);
    if (docked) trigger.current?.focus({ preventScroll: true });
  }
  const content = (
    <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 min-w-0 flex-1 flex-col gap-0">
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3">
        {docked ? (
          <h2 className="text-sm font-semibold">{t.conversation.inspect}</h2>
        ) : (
          <SheetTitle className="text-sm font-semibold">{t.conversation.inspect}</SheetTitle>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t.conversation.closePanel}
              onClick={close}
            >
              <X aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t.conversation.closePanel}</TooltipContent>
        </Tooltip>
      </div>
      <div className="flex shrink-0 items-center border-b border-border px-4">
        <TabsList
          variant="line"
          aria-label={t.conversation.inspect}
          className="flex-1 justify-start"
        >
          <TabsTrigger value="spec">{t.detailTabs.spec}</TabsTrigger>
          <TabsTrigger value="tickets">{t.detailTabs.tickets}</TabsTrigger>
          <TabsTrigger value="diff">{t.conversation.diff}</TabsTrigger>
        </TabsList>
      </div>
      {tab === "spec" && <SpecTab state={state} />}
      {tab === "tickets" && <TicketsTab state={{ ...state, hasTickets: true }} />}
      {tab === "diff" && <Diff key={state.item.slug} state={state} />}
    </Tabs>
  );
  return (
    <>
      {docked ? (
        open && (
          <aside
            aria-label={t.conversation.inspect}
            className="flex w-2/5 max-w-lg min-w-0 shrink-0 flex-col border-l border-border"
          >
            {content}
          </aside>
        )
      ) : (
        <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
          <SheetContent
            className="top-8 right-8 bottom-8 left-8 flex w-auto max-w-md flex-col p-0 sm:left-auto sm:w-96"
            style={{ top: sheetTop }}
            onInteractOutside={(event) => {
              if (trigger.current?.contains(event.target as Node)) event.preventDefault();
              else interactedOutside.current = true;
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (!interactedOutside.current) trigger.current?.focus({ preventScroll: true });
            }}
          >
            {content}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}
