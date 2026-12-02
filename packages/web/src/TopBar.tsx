// SPDX-License-Identifier: Apache-2.0
import type { ProjectSnapshot } from "@stintwork/core";
import { GitBranch, Inbox, Search, Settings } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { animate, m, useMotionValue } from "motion/react";
import { spring, useReducedMotionSafe } from "./ui/motion";
import { rose } from "./moments";
import { RollingNumber } from "./ui/RollingNumber";
import { AppearanceMenu } from "./AppearanceMenu";
import { LanguageMenu } from "./i18n/LanguageMenu";
import { useLanguage } from "./i18n/language";
import { SetupGuide } from "./SetupGuide";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/DropdownMenu";
import { Logo } from "./ui/Logo";
import { Kbd } from "./ui/Kbd";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";

import { additionalRequests, conversationAttentionItems } from "./work-item/requests/queue";
import { useCloseStageProgress } from "./work-item/requests/useCloseStageProgress";

export function TopBar({
  snapshot,
  view = "pipeline",
  onViewChange = () => {},
  onOpenPalette,
  onOpenNeedsYou,
}: {
  snapshot: ProjectSnapshot;
  view?: "overview" | "pipeline";
  onViewChange?: (view: "overview" | "pipeline") => void;
  onOpenPalette: () => void;
  onOpenNeedsYou: () => void;
}) {
  const { t } = useLanguage();
  const indicatorId = useId();
  const reduced = useReducedMotionSafe();
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupMounted, setSetupMounted] = useState(false);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const checks = snapshot.setup.checks;
  const ready = checks.filter((check) => check.status === "ready").length;
  const needsChange = checks.some((check) => check.status === "needs-change");
  const warnings = snapshot.warnings.length;
  const progress = useCloseStageProgress(snapshot.workItems, snapshot.workflows);
  const attentionCount =
    conversationAttentionItems(snapshot, progress).length +
    additionalRequests(snapshot, progress).length;
  const previousCount = useRef(attentionCount);
  const pop = rose(previousCount.current, attentionCount);
  const badgeScale = useMotionValue(1);
  useEffect(() => {
    const count = attentionCount;
    const rising = rose(previousCount.current, count);
    previousCount.current = count;
    if (reduced) {
      badgeScale.set(1);
      return;
    }
    if (!rising && badgeScale.get() === 1) return;
    let animation = animate(badgeScale, rising ? 1.25 : 1, {
      ...spring.celebrate,
      onComplete: () => {
        if (rising) animation = animate(badgeScale, 1, spring.celebrate);
      },
    });
    return () => animation.stop();
  }, [badgeScale, reduced, attentionCount]);

  return (
    <header className="top-bar page-width flex min-h-16 shrink-0 items-center gap-1 bg-background sm:gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <div className="top-project flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-primary text-primary-foreground"
        >
          <Logo />
        </span>
        <strong className="hidden font-bold tracking-tight sm:inline">Stintwork</strong>
        <div
          title={
            snapshot.branch
              ? `${snapshot.name} · ${t.topBar.branchReadOnly(snapshot.branch)}`
              : snapshot.name
          }
          className="flex min-w-0 cursor-default items-center gap-1 rounded-full border border-border bg-card px-2 py-2 text-xs sm:gap-2 sm:px-3"
        >
          <strong className="min-w-[6ch] shrink truncate" data-truncate title={snapshot.name}>
            {snapshot.name}
          </strong>
          {snapshot.branch && (
            <>
              <GitBranch className="size-icon-sm shrink-0" aria-hidden="true" />
              <span
                aria-hidden="true"
                className="min-w-[2ch] max-w-40 shrink-[4] truncate font-mono text-muted-foreground"
                data-truncate
                title={t.topBar.branchReadOnly(snapshot.branch)}
              >
                {snapshot.branch}
              </span>
              <span className="sr-only">{t.topBar.branchReadOnly(snapshot.branch)}</span>
            </>
          )}
        </div>
      </div>
      <nav
        aria-label={t.viewNavigation.label}
        className="flex shrink-0 items-center rounded-full border border-border bg-card p-1"
      >
        {(["overview", "pipeline"] as const).map((entry) => (
          <Button
            key={entry}
            id={`${entry}-view-trigger`}
            size="sm"
            className={
              view === entry
                ? "relative isolate rounded-full bg-transparent px-1.5 py-[9px] text-primary-foreground hover:bg-transparent min-[700px]:px-4"
                : "relative isolate rounded-full px-1.5 py-[9px] min-[700px]:px-4"
            }
            variant="ghost"
            aria-current={view === entry ? "page" : undefined}
            onClick={() => onViewChange(entry)}
          >
            {view === entry && (
              <m.span
                aria-hidden="true"
                data-slot="nav-indicator"
                layoutId={reduced ? undefined : indicatorId}
                transition={spring.selection}
                className="absolute inset-0 -z-10 rounded-full bg-primary"
              />
            )}
            {t.viewNavigation[entry]}
          </Button>
        ))}
      </nav>
      <div className="top-actions flex shrink-0 items-center gap-0 sm:flex-1 sm:justify-end sm:gap-2">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                id="command-palette-trigger"
                variant="secondary"
                size="icon"
                className="lg:w-auto lg:px-3"
                aria-label={t.topBar.openPalette}
                aria-haspopup="dialog"
                onClick={onOpenPalette}
              >
                <Search aria-hidden="true" />
                <span className="hidden lg:inline">{t.topBar.jumpTo}</span>
                <Kbd className="hidden lg:inline-flex">⌘K</Kbd>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t.topBar.openPalette}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                id="needs-you-trigger"
                variant="secondary"
                size="icon"
                className="relative size-9"
                aria-label={`${t.topBar.needsYou} ${attentionCount}${warnings ? ` · ${t.warningCallout.title(warnings)}` : ""}`}
                aria-haspopup="dialog"
                onClick={onOpenNeedsYou}
              >
                <Inbox aria-hidden="true" />
                {attentionCount > 0 && (
                  <m.span
                    data-needs-you-badge
                    data-pop={pop || undefined}
                    style={{ scale: badgeScale }}
                    className="absolute -right-[3px] -top-[3px] grid h-4 min-w-4 place-items-center rounded-full bg-attention px-1 text-eyebrow tabular-nums text-background"
                    aria-hidden="true"
                  >
                    {attentionCount > 99 ? "99+" : <RollingNumber value={attentionCount} />}
                  </m.span>
                )}
                {warnings > 0 && (
                  <span
                    data-warning-dot
                    className="absolute bottom-0 right-0 size-1 rounded-full bg-attention"
                    aria-hidden="true"
                  />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t.topBar.needsYou}</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    id="settings-trigger"
                    ref={settingsTrigger}
                    variant="secondary"
                    size="icon"
                    className="relative size-9"
                    aria-label={t.topBar.settings}
                    aria-describedby={needsChange ? "setup-status" : undefined}
                  >
                    <Settings aria-hidden="true" />
                    {needsChange && (
                      <span
                        data-warning-dot
                        className="absolute right-1 top-1 size-1 rounded-full bg-attention"
                        aria-hidden="true"
                      />
                    )}
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>{t.topBar.settings}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent
              align="end"
              aria-label={t.topBar.settings}
              onFocus={(event) => {
                if (event.target === event.currentTarget) {
                  event.preventDefault();
                  event.currentTarget.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
                }
              }}
              onCloseAutoFocus={(event) => {
                if (setupOpen) event.preventDefault();
              }}
            >
              <LanguageMenu />
              <DropdownMenuSeparator className="my-1 border-t border-border" />
              <AppearanceMenu />
              <DropdownMenuSeparator className="my-1 border-t border-border" />
              <DropdownMenuItem
                aria-haspopup="dialog"
                onSelect={() => {
                  setSetupMounted(true);
                  setSetupOpen(true);
                }}
              >
                {t.topBar.projectSetup}{" "}
                <span className="ml-auto pl-4 text-muted-foreground">
                  {ready}/{checks.length}
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </TooltipProvider>
        {needsChange && (
          <span id="setup-status" className="sr-only">
            {t.topBar.setupIncomplete}
          </span>
        )}
        <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
          {setupMounted && (
            <SetupGuide
              open={setupOpen}
              onExitComplete={() => setSetupMounted(false)}
              workflows={snapshot.workflows}
              onClose={() => setSetupOpen(false)}
              returnFocusRef={settingsTrigger}
            />
          )}
        </Dialog>
      </div>
    </header>
  );
}
