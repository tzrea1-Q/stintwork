// SPDX-License-Identifier: Apache-2.0

import {
  type AgentProfile,
  builtInWorkflows,
  type Milestone,
  type Warning,
  type WorkflowDefinitions,
} from "@stintwork/core";
import type { BoardWorkItem } from "./WorkItemCard";
import { useEffect, useRef, useState } from "react";
import { Conversation } from "./work-item/Conversation";
import { DrawerContent } from "./work-item/DrawerContent";
import { Footer } from "./work-item/Footer";
import { Header } from "./work-item/Header";
import { ReviewOverlay } from "./ReviewOverlay";
import { ChecksPanel } from "./ChecksPanel";
import { Button } from "./ui/Button";
import { isKeyboardInput } from "./ui/input-modality";
import { TooltipProvider } from "./ui/Tooltip";
import { DrawerContainer } from "./work-item/DrawerContainer";
import { useDrawerState } from "./work-item/useDrawerState";
export function WorkItemDrawer({
  item,
  initialUrlOpen = false,
  mainHead,
  localTracker = true,
  milestone,
  onClose,
  agents = [],
  warnings = [],
  workflows = builtInWorkflows,
  onCustomiseWorkflow,
  githubReadOnly = false,
  githubRetryAt,
  pendingPermissions = false,
  attentionCount = 0,
  onOpenNeedsYou,
  full = false,
  onFullChange,
  conversation = false,
}: {
  conversation?: boolean;
  full?: boolean;
  onFullChange?: (full: boolean) => void;
  item: BoardWorkItem;
  initialUrlOpen?: boolean;
  mainHead?: string;
  localTracker?: boolean;
  pendingPermissions?: boolean;
  attentionCount?: number;
  onOpenNeedsYou?: () => void;
  githubReadOnly?: boolean;
  githubRetryAt?: string;
  milestone?: Milestone;
  onClose: () => void;
  agents?: AgentProfile[];
  warnings?: Warning[];
  workflows?: WorkflowDefinitions;
  onCustomiseWorkflow?: (id: string) => void;
}) {
  const [details, setDetails] = useState(false);
  const detailsButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const detailsChanged = useRef(false);
  useEffect(() => {
    if (detailsChanged.current) (details ? backButton.current : detailsButton.current)?.focus();
  }, [details]);
  function changeDetails(open: boolean) {
    detailsChanged.current = true;
    setDetails(open);
  }
  const state = useDrawerState({
    item,
    initialUrlOpen,
    mainHead,
    localTracker,
    milestone,
    onClose,
    agents,
    warnings,
    workflows,
    onCustomiseWorkflow,
    githubReadOnly,
    githubRetryAt,
    pendingPermissions,
    attentionCount,
    onOpenNeedsYou,
    full,
    onFullChange,
    conversation,
  });
  useEffect(() => {
    if (!conversation) return;
    if (state.skipInitialFocus.current) {
      state.skipInitialFocus.current = false;
      return;
    }
    const previous = document.activeElement;
    state.opener.current = previous instanceof HTMLElement ? previous : null;
    state.autoFocusing.current = true;
    (isKeyboardInput() ? state.closeButton.current : state.panel.current)?.focus({
      preventScroll: true,
    });
    state.autoFocusing.current = false;
  }, [
    conversation,
    state.panel,
    state.closeButton,
    state.skipInitialFocus,
    state.opener,
    state.autoFocusing,
  ]);
  if (!conversation) return <DrawerContainer state={state} />;
  const mainState = { ...state, docked: true, onFullChange: undefined };
  return (
    <TooltipProvider>
      <main
        ref={state.panel}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            !event.defaultPrevented &&
            !state.reviewOpen &&
            !(
              event.target instanceof Element &&
              event.target.closest('[role="dialog"], [role="listbox"], [role="menu"]')
            )
          ) {
            event.preventDefault();
            state.close();
          }
        }}
        className="work-item-drawer flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card shadow-card"
        aria-label={item.title}
      >
        {pendingPermissions && (
          <button
            type="button"
            className="shrink-0 border-b border-attention/30 bg-card px-4 py-2 text-left text-sm text-attention-foreground"
            onClick={onOpenNeedsYou}
          >
            {state.t.needsYou.pendingPermissions}
          </button>
        )}
        {githubReadOnly && (
          <p role="status" className="px-4 py-2 text-sm text-attention-foreground">
            {state.t.board.githubStatus.readOnly}
          </p>
        )}
        {details ? (
          <>
            <Button ref={backButton} variant="secondary" onClick={() => changeDetails(false)}>
              {state.t.conversation.back}
            </Button>
            <DrawerContent state={mainState} />
          </>
        ) : (
          <>
            <Header
              state={mainState}
              onDetails={() => changeDetails(true)}
              detailsButton={detailsButton}
            />
            <Conversation state={mainState} />
            <Footer state={mainState} conversation />
            {(state.reviewOpen || state.reviewMounted) && (
              <ReviewOverlay
                open={state.reviewOpen}
                onExitComplete={() => state.setReviewMounted(false)}
                reviewStageId={state.reviewStageId}
                item={item}
                onClose={() => state.setReviewOpen(false)}
                checks={<ChecksPanel item={item} shipPaused={state.shipPaused} />}
              />
            )}
          </>
        )}
      </main>
    </TooltipProvider>
  );
}
