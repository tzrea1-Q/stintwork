// SPDX-License-Identifier: Apache-2.0

import {
  activeStints,
  type AgentProfile,
  type AttentionItem,
  builtInWorkflows,
  type Milestone,
  type PermissionLevel,
  stageAgent,
  type Warning,
  type WorkflowDefinitions,
} from "@stintwork/core";
import { useEffect, useRef, useState } from "react";
import { agentName } from "./agent-name";
import { BriefPreviewOwner } from "./BriefPreview";
import { ChecksPanel } from "./ChecksPanel";
import { ReviewOverlay } from "./ReviewOverlay";
import { Button } from "./ui/Button";
import { isKeyboardInput } from "./ui/input-modality";
import { TooltipProvider } from "./ui/Tooltip";
import type { BoardWorkItem } from "./WorkItemCard";
import { Conversation } from "./work-item/Conversation";
import { DrawerContainer } from "./work-item/DrawerContainer";
import { DrawerContent } from "./work-item/DrawerContent";
import { Footer } from "./work-item/Footer";
import { Header } from "./work-item/Header";
import { useDrawerState } from "./work-item/useDrawerState";
export function WorkItemDrawer({
  item,
  initialUrlOpen = false,
  mainBranch,
  hasGithubRemote,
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
  attentionItems = [],
  onOpenNeedsYou,
  full = false,
  onFullChange,
  conversation = false,
  projectPermissionLevel,
}: {
  conversation?: boolean;
  projectPermissionLevel?: PermissionLevel;
  full?: boolean;
  onFullChange?: (full: boolean) => void;
  item: BoardWorkItem;
  initialUrlOpen?: boolean;
  mainBranch?: string;
  hasGithubRemote?: boolean;
  mainHead?: string;
  localTracker?: boolean;
  pendingPermissions?: boolean;
  attentionItems?: AttentionItem[];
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
  const [optimisticReplies, setOptimisticReplies] = useState<
    { stintId: string; id: string; text: string }[]
  >([]);
  useEffect(() => {
    const showConversation = () => setDetails(false);
    window.addEventListener("stintwork:request", showConversation);
    return () => window.removeEventListener("stintwork:request", showConversation);
  }, []);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [inspectionDocked, setInspectionDocked] = useState(
    () =>
      typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1180px)").matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(min-width: 1180px)");
    const update = () => setInspectionDocked(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const detailsButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const detailsChanged = useRef(false);
  useEffect(() => {
    if (detailsChanged.current) (details ? backButton.current : detailsButton.current)?.focus();
  }, [details]);
  function changeDetails(open: boolean) {
    detailsChanged.current = true;
    if (open) setInspectionOpen(false);
    setDetails(open);
  }
  const state = useDrawerState({
    item,
    projectPermissionLevel,
    initialUrlOpen,
    mainBranch,
    hasGithubRemote,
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
    attentionItems,
    onOpenNeedsYou,
    full,
    onFullChange,
    conversation,
  });
  const implementationStage = state.workflow.stages.find((stage) => stage.column === "implement");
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
  const active = state.item.activeStint;
  useEffect(() => {
    setOptimisticReplies((current) => {
      const running = activeStints(item);
      const pending = current.filter((reply) =>
        running.some(
          (stint) =>
            stint.id === reply.stintId &&
            !stint.events.some(
              (event) => event.type === "developer_message" && event.id === reply.id,
            ),
        ),
      );

      return pending.length === current.length ? current : pending;
    });
  }, [item]);
  if (!conversation)
    return (
      <BriefPreviewOwner item={item} workflows={workflows}>
        <DrawerContainer state={state} />
      </BriefPreviewOwner>
    );
  const optimistic = optimisticReplies.filter(
    (reply) =>
      reply.stintId === active?.id &&
      !active.events.some((event) => event.type === "developer_message" && event.id === reply.id),
  );
  const mainState = {
    ...state,
    item:
      active && optimistic.length
        ? {
            ...state.item,
            activeStint: {
              ...active,
              events: [
                ...active.events,
                ...optimistic.map(({ id, text }) => ({
                  type: "developer_message" as const,
                  id,
                  text,
                  delivery: "queued" as const,
                })),
              ],
            },
          }
        : state.item,
    docked: true,
    onFullChange: undefined,
  };
  return (
    <BriefPreviewOwner item={item} workflows={workflows}>
      <TooltipProvider>
        <main
          ref={state.panel}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              !event.defaultPrevented &&
              event.currentTarget.contains(event.target as Node) &&
              !state.reviewOpen &&
              !document.querySelector('[role="tooltip"]') &&
              !(
                event.target instanceof Element &&
                event.target.closest('[role="dialog"], [role="listbox"], [role="menu"]')
              )
            ) {
              event.preventDefault();
              if (inspectionOpen && inspectionDocked) {
                setInspectionOpen(false);
                state.moreButton.current?.focus({ preventScroll: true });
              } else state.close();
            }
          }}
          className="work-item-drawer flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card shadow-card"
          aria-label={item.title}
        >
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
                onInspect={() => setInspectionOpen(true)}
              />
              <Conversation
                state={mainState}
                docked={inspectionDocked}
                inspectionOpen={inspectionOpen}
                setInspectionOpen={setInspectionOpen}
                inspectionButton={state.moreButton}
              />
              <Footer
                state={mainState}
                conversation
                onOptimisticReply={(reply, rejected) =>
                  setOptimisticReplies((current) =>
                    rejected
                      ? current.filter(
                          (entry) => entry.id !== reply.id || entry.stintId !== reply.stintId,
                        )
                      : [...current, reply],
                  )
                }
              />
              {(state.reviewOpen || state.reviewMounted) && (
                <ReviewOverlay
                  open={state.reviewOpen}
                  onExitComplete={() => state.setReviewMounted(false)}
                  reviewStageId={state.reviewStageId}
                  target={state.reviewTarget}
                  item={item}
                  fixAgent={
                    implementationStage
                      ? agentName(
                          stageAgent(item, implementationStage.id, state.agents, state.workflows),
                          state.agents,
                        )
                      : undefined
                  }
                  onClose={() => {
                    state.setReviewOpen(false);
                    state.setReviewTarget(undefined);
                  }}
                  checks={<ChecksPanel item={item} shipPaused={state.shipPaused} />}
                />
              )}
            </>
          )}
        </main>
      </TooltipProvider>
    </BriefPreviewOwner>
  );
}
