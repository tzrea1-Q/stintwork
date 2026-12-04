// SPDX-License-Identifier: Apache-2.0

import {
  type AgentPreparationProgress,
  type AgentProfile,
  agentUnavailable,
  type Brief,
  briefAvailability,
  builtInWorkflows,
  defaultPermissionLevel,
  isPermissionLevel,
  type PermissionLevel,
  permissionLevels,
  permissionPolicy,
  readCoreTextWire,
  stageAgent,
  type Ticket,
  type WorkflowDefinitions,
} from "@stintwork/core";
import { Copy, FileText, LoaderCircle, Shield, User, X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  CoreTextError,
  readResponseJson,
  translateCoreText,
  useErrorText,
  useLanguage,
} from "./i18n/language";
import { stageName as translatedStageName } from "./i18n/workflow-names";
import { AgentAvatar } from "./ui/AgentAvatar";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { CodeBlock } from "./ui/CodeBlock";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/Dialog";
import { Disclosure } from "./ui/Disclosure";
import { Item, ItemContent, ItemMedia } from "./ui/Item";
import { PropertyList, PropertyRow } from "./ui/PropertyRow";
import { SelectField } from "./ui/SelectField";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";
import type { BoardWorkItem } from "./WorkItemCard";
import { agentName } from "./agent-name";

const PreviewContext = createContext<{
  open: (ticket: number | null, conversational: boolean) => void;
  starting: boolean;
} | null>(null);

export function BriefPreviewOwner({
  item,
  workflows,
  children,
}: {
  item: BoardWorkItem;
  workflows: WorkflowDefinitions;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const [target, setTarget] = useState<{
    ticket: number | null;
    conversational: boolean;
    stageName: string;
    stage: string | undefined;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const started = useRef(false);
  const workflow = workflows[item.workflow];
  const stage = workflow.stages.find(({ id }) => id === item.stage);
  useEffect(() => {
    if (!target || started.current) return;
    const ticket =
      target.ticket === null
        ? undefined
        : item.tickets.find((entry) => entry.number === target.ticket);
    if (
      target.stage !== item.stage ||
      item.activeStint ||
      (target.ticket !== null && (!ticket || briefAvailability(item, ticket, workflows) !== null))
    )
      setOpen(false);
  }, [item, target, workflows]);
  return (
    <PreviewContext.Provider
      value={{
        starting,
        open: (ticket, conversational) => {
          started.current = false;
          setTarget({
            ticket,
            stage: item.stage,
            conversational,
            stageName: stage ? translatedStageName(workflow, stage, t) : "",
          });
          setOpen(true);
        },
      }}
    >
      {children}
      {target && (
        <BriefPreviewSheet
          conversational={target.conversational}
          open={open}
          onExitComplete={() => setTarget(null)}
          onStartingChange={(value) => {
            if (value) started.current = true;
            setStarting(value);
          }}
          slug={item.slug}
          title={item.title}
          intent={item.intent}
          ticketNumber={target.ticket}
          github={!!item.github}
          stageName={target.stageName}
          onClose={() => setOpen(false)}
        />
      )}
    </PreviewContext.Provider>
  );
}

export function useBriefPreviewStarting() {
  return useContext(PreviewContext)?.starting ?? false;
}

export function TicketBriefPreview({
  item,
  ticket,
  workflows,
  githubReadOnly,
  conversational = false,
}: {
  item: BoardWorkItem;
  githubReadOnly?: boolean;
  ticket: Ticket;
  workflows?: WorkflowDefinitions;
  conversational?: boolean;
}) {
  return (
    <StintBriefAction
      key={`${item.slug}:${item.stage}:${ticket.number}`}
      item={item}
      ticket={ticket}
      githubReadOnly={githubReadOnly}
      workflows={workflows}
      conversational={conversational}
    />
  );
}

export function StageBriefPreview({
  item,
  workflows,
  githubReadOnly,
  conversational = false,
  agents = [],
}: {
  item: BoardWorkItem;
  githubReadOnly?: boolean;
  workflows?: WorkflowDefinitions;
  conversational?: boolean;
  agents?: AgentProfile[];
}) {
  return (
    <StintBriefAction
      key={`${item.slug}:${item.stage}`}
      item={item}
      workflows={workflows}
      githubReadOnly={githubReadOnly}
      conversational={conversational}
      agents={agents}
    />
  );
}

function StintBriefAction({
  item,
  ticket,
  workflows = builtInWorkflows,
  githubReadOnly = false,
  conversational = false,
  agents = [],
}: {
  item: BoardWorkItem;
  githubReadOnly?: boolean;
  ticket?: Ticket;
  workflows?: WorkflowDefinitions;
  conversational?: boolean;
  agents?: AgentProfile[];
}) {
  const { t } = useLanguage();
  const owner = useContext(PreviewContext);
  const workflow = workflows[item.workflow];
  const stage = workflow.stages.find(({ id }) => id === item.stage);
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [mounted, setMounted] = useState(false);
  const stageAction = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  const availability = briefAvailability(item, ticket, workflows);
  const reason = githubReadOnly
    ? t.board.githubStatus.readOnly
    : item.activeStint
      ? t.stints.alreadyActive
      : availability === null
        ? null
        : translateCoreText(availability, t);

  useEffect(() => {
    if (ticket) return;
    const id = `start-stage:${item.slug}`;
    const focus = () => queueMicrotask(() => stageAction.current?.focus());
    if (new URL(window.location.href).searchParams.get("request") === id) focus();
    const open = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) focus();
    };
    window.addEventListener("stintwork:request", open);
    return () => window.removeEventListener("stintwork:request", open);
  }, [item.slug, ticket]);

  useEffect(() => {
    if (reason && !starting) setOpen(false);
  }, [reason, starting]);

  return (
    <div className="brief-action mb-4 flex flex-wrap items-center gap-3 text-sm">
      <Button
        ref={stageAction}
        disabled={reason !== null}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => {
          if (owner) owner.open(ticket?.number ?? null, conversational);
          else {
            setMounted(true);
            setOpen(true);
          }
        }}
      >
        {item.stints.some((stint) => stint.recovery?.state === "fallback")
          ? t.stints.startNewStint
          : !ticket && stage
            ? t.conversation.startStage(translatedStageName(workflow, stage, t))
            : t.stints.startStint}
      </Button>
      {!ticket && stage && !reason && (
        <p
          className="basis-full text-xs text-muted-foreground"
          data-truncate
          title={`${agentName(stageAgent(item, stage.id, agents, workflows), agents)} · ${t.conversation.stageOutput[stage.column]}`}
        >
          {agentName(stageAgent(item, stage.id, agents, workflows), agents)} ·{" "}
          {t.conversation.stageOutput[stage.column]}
        </p>
      )}
      {reason && (
        <p id={reasonId} className="muted text-muted-foreground" data-truncate title={reason}>
          {reason}
        </p>
      )}
      {mounted && (
        <BriefPreviewSheet
          conversational={conversational}
          open={open && (!reason || starting)}
          onExitComplete={() => setMounted(false)}
          onStartingChange={setStarting}
          slug={item.slug}
          title={item.title}
          intent={item.intent}
          ticketNumber={ticket?.number ?? null}
          github={!!item.github}
          stageName={stage ? translatedStageName(workflow, stage, t) : ""}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

function BriefPreviewSheet({
  conversational,
  open,
  onExitComplete,
  slug,
  title,
  intent,
  ticketNumber,
  github,
  stageName,
  onClose,
  onStartingChange,
}: {
  conversational: boolean;
  open: boolean;
  onExitComplete: () => void;
  onStartingChange: (starting: boolean) => void;
  slug: string;
  title: string;
  intent?: string;
  ticketNumber: number | null;
  github: boolean;
  stageName: string;
  onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const closeButton = useRef<HTMLButtonElement>(null);
  const [closeTip, setCloseTip] = useState(false);
  const agentAvailabilityId = useId();
  const selectId = useId();
  const [brief, setBrief] = useState<Brief | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [agent, setAgent] = useState("");
  const [permissionLevel, setPermissionLevel] = useState<PermissionLevel>(defaultPermissionLevel);
  const [projectDefault, setProjectDefault] = useState<PermissionLevel>(defaultPermissionLevel);
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultError, setDefaultError] = useErrorText();
  const [error, setError] = useErrorText({
    loadBriefFailed: t.stints.loadBriefFailed,
    loadAgentsFailed: t.stints.loadAgentsFailed,
  });
  const [copyStatus, setCopyStatus] = useState("");
  const [starting, setStarting] = useState(false);
  const [preparation, setPreparation] = useState<AgentPreparationProgress | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const startRequest = useRef<AbortController>();
  useEffect(() => () => startRequest.current?.abort(), []);
  const [stintId, setStintId] = useState<string>();
  const cancelRequested = useRef(false);
  const [startError, setStartError] = useErrorText();
  const selectedAgent = agents.find(({ id }) => id === agent);
  const availability = selectedAgent ? agentUnavailable(selectedAgent) : null;
  const unavailable = selectedAgent
    ? availability === null
      ? null
      : translateCoreText(availability, t)
    : t.stints.agentNotRegistered;
  const policy = selectedAgent ? permissionPolicy(selectedAgent, permissionLevel) : null;
  const warnings = policy?.warnings ?? brief?.warnings ?? [];
  const selection = preparation ?? selectedAgent?.availability?.selection;
  const prepCopy = t.stints.preparation;
  const state = selectedAgent?.availability?.available
    ? "ready"
    : selectedAgent?.availability?.kind === "login-required"
      ? "login-required"
      : startError
        ? "preparation-failed"
        : (selectedAgent?.availability?.kind ?? "not-prepared");
  const phase = preparation?.phase === "ready" && state !== "ready" ? "smoke" : preparation?.phase;
  const activePreparation = starting && !cancelled && state !== "ready";

  const helper = !brief
    ? t.stints.readingAgents
    : !agents.length
      ? t.stints.noAgents
      : (unavailable ??
        (state === "not-prepared" && !starting ? t.stints.notPreparedExplanation : ""));
  const selectionDetails = selectedAgent && selection && (
    <>
      {selection.source !== "pending" && (
        <Badge variant="secondary">
          {prepCopy.source}: {prepCopy[selection.source]}
        </Badge>
      )}
      <p className="font-medium">
        {selectedAgent.displayName}
        {selection.executable?.version && ` ${selection.executable.version}`}
        {selection.adapterVersion && ` · ${prepCopy.adapter} ${selection.adapterVersion}`}
      </p>
      {!selection.executable?.version && (
        <p className="text-muted-foreground">
          {prepCopy.version}: {prepCopy.unchecked}
        </p>
      )}
      <p className="text-muted-foreground">
        {selection.reason === "native"
          ? prepCopy.reasons.native(selectedAgent.displayName)
          : prepCopy.reasons[selection.reason]}
      </p>
      {selectedAgent.id !== "antigravity" &&
        selection.reason !== "native" &&
        selection.source !== "pending" && (
          <p className="text-muted-foreground">
            {selection.source === "bundled"
              ? selection.downloadBytes
                ? prepCopy.bundledNotice(Math.round(selection.downloadBytes / 1_000_000))
                : prepCopy.bundledSizePending
              : prepCopy.installedNotice}
          </p>
        )}
      {selection.executable?.path && (
        <Disclosure label={prepCopy.details}>
          <span className="text-muted-foreground">{prepCopy.executable}</span>
          <CodeBlock>{selection.executable.path}</CodeBlock>
        </Disclosure>
      )}
    </>
  );

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    async function load() {
      let fallback: "loadBriefFailed" | "loadAgentsFailed" = "loadBriefFailed";
      try {
        const [response, registryResponse] = await Promise.all([
          fetch(
            `/api/work-items/${encodeURIComponent(slug)}${ticketNumber === null ? "" : `/tickets/${ticketNumber}`}/brief-preview`,
            { signal: request.signal, cache: "no-store" },
          ),
          fetch("/api/agents", { signal: request.signal, cache: "no-store" }),
        ]);
        if (!response.ok) {
          const failure: { reason?: string } = await readResponseJson(response);
          throw new CoreTextError(failure, "");
        }
        if (!registryResponse.ok) {
          fallback = "loadAgentsFailed";
          const failure: { reason?: string } = await readResponseJson(registryResponse);
          throw new CoreTextError(failure, "");
        }
        const preview: Brief = await readResponseJson(response);
        const registry: { agents: AgentProfile[] } = await readResponseJson(registryResponse);
        if (!request.signal.aborted) {
          setBrief(preview);
          setAgents(registry.agents);
          setAgent(preview.agent ?? registry.agents[0]?.id ?? "");
          setPermissionLevel(preview.permissionLevel ?? defaultPermissionLevel);
          setProjectDefault(preview.permissionLevel ?? defaultPermissionLevel);
        }
      } catch (cause) {
        if (!request.signal.aborted) {
          setError(cause instanceof Error && cause.message ? cause : { key: fallback });
        }
      }
    }
    void load();
    return () => request.abort();
  }, [slug, ticketNumber, setError, open]);

  async function copy() {
    if (!brief) return;
    try {
      await navigator.clipboard.writeText(brief.prompt);
      setCopyStatus(t.stints.copied);
    } catch {
      setCopyStatus(t.stints.copyPromptFailed);
    }
  }

  async function preparationAction(action: "stop" | "confirm-agent") {
    if (!stintId) return;
    const previous = preparation;
    if (action === "stop") {
      cancelRequested.current = true;
      setCancelled(true);
    } else setPreparation((event) => (event ? { ...event, phase: "waiting" } : event));
    try {
      const response = await fetch(`/api/stints/${encodeURIComponent(stintId)}/${action}`, {
        method: "POST",
      });
      if (!response.ok)
        throw new CoreTextError(await readResponseJson(response), t.stints.startFailed);
    } catch (cause) {
      if (action === "stop") {
        cancelRequested.current = false;
        setCancelled(false);
      } else setPreparation(previous);
      setStartError(cause instanceof Error ? cause : t.stints.startFailed);
    }
  }

  async function start() {
    if (!brief || !agent || starting || unavailable) return;
    setStarting(true);
    onStartingChange(true);
    setPreparation((current) => (current ? { ...current, phase: "waiting" } : null));
    setAgents((current) =>
      current.map((candidate) =>
        candidate.id === agent
          ? {
              ...candidate,
              availability: {
                ...candidate.availability,
                available: false,
                canStart: true,
                kind: "not-prepared",
                reason: undefined,
              },
            }
          : candidate,
      ),
    );
    setCancelled(false);
    cancelRequested.current = false;
    setStintId(undefined);
    startRequest.current = new AbortController();
    setStartError("");
    try {
      const response = await fetch("/api/stints", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        signal: startRequest.current.signal,
        body: JSON.stringify({
          workItem: slug,
          ticket: ticketNumber,
          agent,
          permissionLevel,
          ...(conversational ? { conversational: true } : {}),
        }),
      });
      if (!response.ok) {
        const failure: { reason?: string } = await readResponseJson(response);
        throw new CoreTextError(failure, t.stints.startFailed);
      }
      if (response.headers.get("content-type")?.includes("application/x-ndjson")) {
        const reader = response.body?.getReader();
        if (!reader) throw new Error(t.stints.startFailed);
        const decoder = new TextDecoder();
        let pending = "";
        let completed = false;
        for (;;) {
          const { value, done } = await reader.read();
          pending += decoder.decode(value, { stream: !done });
          const lines = pending.split("\n");
          pending = lines.pop() ?? "";
          for (const line of lines) {
            if (!line) continue;
            const event = JSON.parse(line);
            if (event.type === "availability")
              setAgents((current) =>
                current.map((candidate) =>
                  candidate.id === event.agent
                    ? {
                        ...candidate,
                        availability: readCoreTextWire(
                          event.availability,
                        ) as AgentProfile["availability"],
                      }
                    : candidate,
                ),
              );
            if (event.stintId) setStintId(event.stintId);
            if (event.type === "preparation")
              setPreparation((current) => ({
                ...(!event.progress.source || current?.source === event.progress.source
                  ? current
                  : {}),
                ...event.progress,
              }));
            if (event.type === "result") {
              completed = true;
              if (event.status !== 201) throw new CoreTextError(event.body, t.stints.startFailed);
            }
          }
          if (done) break;
        }
        if (!completed) throw new Error(t.stints.startFailed);
      }
      if (!cancelRequested.current) onClose();
    } catch (cause) {
      if (!cancelRequested.current)
        setStartError(cause instanceof Error ? cause : t.stints.startFailed);
    } finally {
      setStarting(false);
      onStartingChange(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onExitComplete={onExitComplete}
        className="brief-preview-sheet flex h-[calc(100dvh-64px)] max-h-[calc(100dvh-64px)] w-3xl max-w-[calc(100vw-64px)] flex-col p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          closeButton.current?.focus();
        }}
      >
        <header className="shrink-0 border-b border-border p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <DialogTitle className="text-xl font-medium">{t.stints.briefPreview}</DialogTitle>
            <TooltipProvider>
              <Tooltip open={closeTip}>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    ref={closeButton}
                    aria-label={t.stints.closeBrief}
                    onPointerEnter={() => setCloseTip(true)}
                    onPointerLeave={() => setCloseTip(false)}
                    onClick={onClose}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t.stints.closeBrief}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <DialogDescription className="mt-3 break-words text-muted-foreground">
            {title} · {stageName}
            {ticketNumber !== null && ` · ${t.stints.briefTicket(ticketNumber, github)}`}
          </DialogDescription>
        </header>
        <div className="brief-preview-content min-h-0 flex-1 overflow-auto overscroll-contain space-y-6 p-4 text-sm leading-relaxed [overflow-wrap:anywhere] sm:p-6 [&_section>h3]:mb-4 [&_h3]:font-medium [&_.brief-handoff_dt]:mt-4 [&_dt]:font-medium [&_dd]:whitespace-pre-wrap [&_pre]:mt-2">
          {brief && (
            <section>
              <p>
                {t.stints.stageSummary(
                  stageName,
                  brief.skill?.replace(/^\//, "").replaceAll("-", " ") ?? "",
                )}
              </p>
              {intent && <p className="mt-4 whitespace-pre-wrap">{intent}</p>}
            </section>
          )}
          <section className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <section aria-label={t.stints.agent} className="brief-agent min-w-0">
                <PropertyList className="[&_h3]:m-0 [&_dt]:mt-0 [&_[role=group]]:items-center [&_[role=group]]:py-0">
                  <PropertyRow
                    icon={User}
                    label={<h3>{t.stints.agent}</h3>}
                    value={
                      <div className="flex min-w-0 items-center gap-2">
                        <label htmlFor={`${selectId}-agent`} className="min-w-0">
                          <span className="sr-only">{t.stints.agent}</span>
                          <SelectField
                            id={`${selectId}-agent`}
                            className="w-auto"
                            aria-label={t.stints.agent}
                            value={agent}
                            onValueChange={(value) => {
                              setAgent(value);
                              setPreparation(null);
                              setStartError("");
                              setCancelled(false);
                            }}
                            aria-describedby={agentAvailabilityId}
                            disabled={!agents.length || starting}
                            options={[
                              ...(agent && !selectedAgent
                                ? [
                                    {
                                      value: agent,
                                      disabled: true,
                                      label: `${agent} — ${t.stints.notRegistered}`,
                                    },
                                  ]
                                : []),
                              ...agents.map((candidate) => {
                                const availability = agentUnavailable(candidate);
                                const reason =
                                  availability === null ? null : translateCoreText(availability, t);
                                return {
                                  value: candidate.id,
                                  disabled: !!reason,
                                  label: `${candidate.displayName}${candidate.experimental ? ` (${t.stints.experimental})` : ""}${reason ? ` — ${reason}` : ""}`,
                                };
                              }),
                            ]}
                          />
                        </label>
                        {selectedAgent && (
                          <Badge
                            className="shrink-0 whitespace-nowrap"
                            variant={
                              cancelled
                                ? "secondary"
                                : state === "ready"
                                  ? "success"
                                  : state === "preparation-failed"
                                    ? "danger"
                                    : "warning"
                            }
                          >
                            {cancelled
                              ? prepCopy.cancelledState
                              : activePreparation
                                ? preparation?.phase === "confirm"
                                  ? prepCopy.awaitingConfirmation
                                  : prepCopy.preparing
                                : prepCopy.states[state]}
                          </Badge>
                        )}
                        {selectedAgent?.experimental && (
                          <Badge variant="secondary">{t.stints.experimental}</Badge>
                        )}
                      </div>
                    }
                  />
                </PropertyList>
              </section>
              <section>
                <PropertyList className="[&_h3]:m-0 [&_dt]:mt-0 [&_[role=group]]:items-center [&_[role=group]]:py-0">
                  <PropertyRow
                    icon={Shield}
                    label={<h3>{t.stints.permissionLevel}</h3>}
                    value={
                      <label htmlFor={`${selectId}-permissionLevel`}>
                        <span className="sr-only">{t.stints.permissionLevel}</span>
                        <SelectField
                          id={`${selectId}-permissionLevel`}
                          className="w-auto"
                          aria-label={t.stints.permissionLevel}
                          value={permissionLevel}
                          disabled={!brief || starting || savingDefault}
                          onValueChange={(value) => {
                            if (isPermissionLevel(value)) setPermissionLevel(value);
                          }}
                          options={permissionLevels.map((level) => ({
                            value: level,
                            label: t.stints.permissionLevels[level],
                          }))}
                        />
                      </label>
                    }
                  />
                </PropertyList>
                {permissionLevel !== projectDefault && (
                  <>
                    <p className="muted text-muted-foreground">
                      {t.stints.projectDefault} {t.stints.permissionLevels[projectDefault]}
                    </p>
                    <Button
                      disabled={
                        !brief || starting || savingDefault || permissionLevel === projectDefault
                      }
                      onClick={async () => {
                        setSavingDefault(true);
                        setDefaultError("");
                        try {
                          const response = await fetch("/api/project/permission-level", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ permissionLevel }),
                          });
                          if (!response.ok) {
                            const body = await readResponseJson(response);
                            throw new CoreTextError(body, t.stints.saveDefaultFailed);
                          }
                          setProjectDefault(permissionLevel);
                        } catch (error) {
                          setDefaultError(error instanceof Error ? error : String(error));
                        } finally {
                          setSavingDefault(false);
                        }
                      }}
                    >
                      {t.stints.useProjectDefault}
                    </Button>
                  </>
                )}
                {defaultError && (
                  <p role="alert" className="warning text-attention-foreground">
                    {defaultError}
                  </p>
                )}
              </section>
            </div>
            {selection && !starting && !preparation ? (
              <Disclosure
                className="[&_summary]:py-0 [&_summary]:text-muted-foreground"
                label={<span id={agentAvailabilityId}>{helper || prepCopy.details}</span>}
              >
                <div className="mt-4 space-y-4">{selectionDetails}</div>
              </Disclosure>
            ) : (
              <>
                <p id={agentAvailabilityId} className="text-muted-foreground empty:hidden">
                  {helper}
                </p>
                {selectionDetails && <div className="space-y-4">{selectionDetails}</div>}
              </>
            )}
            {selectedAgent &&
              (activePreparation ||
                cancelled ||
                startError ||
                (!unavailable && selectedAgent.availability?.reason) ||
                selectedAgent.availability?.kind === "login-required") && (
                <div className="space-y-4">
                  {(activePreparation || cancelled) && (
                    <div role="status">
                      {cancelled
                        ? prepCopy.cancelled
                        : phase
                          ? prepCopy.phases[phase]
                          : prepCopy.phases.smoke}
                      {activePreparation &&
                        phase &&
                        phase !== "selected" &&
                        phase !== "confirm" && (
                          <div
                            role="progressbar"
                            aria-label={prepCopy.progress}
                            aria-valuetext={prepCopy.phases[phase]}
                            className="mt-2 inline-flex text-muted-foreground"
                          >
                            <LoaderCircle
                              aria-hidden="true"
                              className="size-icon-sm motion-safe:animate-spin"
                            />
                          </div>
                        )}
                    </div>
                  )}
                  {startError && (
                    <p role="alert" className="warning text-attention-foreground">
                      {startError}
                    </p>
                  )}
                  {!unavailable && !startError && selectedAgent.availability?.reason && (
                    <p>{translateCoreText(selectedAgent.availability.reason, t)}</p>
                  )}
                  {selectedAgent.availability?.kind === "login-required" && (
                    <p>
                      {prepCopy.loginHint}{" "}
                      <code>{selectedAgent.capabilities.authenticationRequired.loginCommand}</code>
                    </p>
                  )}
                </div>
              )}
          </section>
          {warnings.length > 0 && (
            <section
              role="alert"
              aria-label={t.warningCallout.title(warnings.length)}
              className="rounded-md border border-attention/30 bg-attention-soft p-3 text-attention-foreground"
            >
              <ul className="space-y-2">
                {warnings.map((warning) => (
                  <li key={warning.code} className="whitespace-pre-wrap">
                    <p>{translateCoreText(warning, t)}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {error ? (
            <p role="alert" className="warning text-attention-foreground">
              {error}
            </p>
          ) : !brief ? (
            <p role="status" className="muted text-muted-foreground">
              {t.stints.readingBrief}
            </p>
          ) : (
            <>
              <section>
                <Disclosure
                  className="[&_summary]:py-0 [&_summary_h3]:m-0"
                  label={<h3>{t.stints.readsFiles(brief.pointers.length)}</h3>}
                >
                  <ul className="mt-4">
                    {brief.pointers.map(({ path, reason }) => (
                      <li key={path}>
                        <Item size="sm">
                          <ItemMedia>
                            <FileText aria-hidden="true" className="size-4" />
                          </ItemMedia>
                          <ItemContent>
                            <code className="break-all">{path}</code>
                            <span className="text-muted-foreground">
                              {translateCoreText(reason, t)}
                            </span>
                          </ItemContent>
                        </Item>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              </section>
              {brief.checkpointCommit && (
                <section>
                  <h3>{t.stints.checkpointCommit}</h3>
                  <code>{brief.checkpointCommit}</code>
                </section>
              )}
              {!brief.lastHandoff && !brief.changedPaths.length ? (
                <p className="text-muted-foreground">{t.stints.firstHandoff}</p>
              ) : (
                <section>
                  <h3>
                    {t.stints.lastHandoff}
                    {brief.lastHandoff &&
                      ` (${brief.lastHandoff.stint}, ${brief.lastHandoff.agent})`}
                  </h3>
                  {brief.lastHandoff ? (
                    <blockquote className="border-l-2 border-border pl-4">
                      <div className="flex items-center gap-2">
                        <AgentAvatar
                          agent={brief.lastHandoff.agent}
                          name={brief.lastHandoff.agent}
                        />
                        <span>
                          {brief.lastHandoff.agent} · {brief.lastHandoff.stint}
                        </span>
                      </div>
                      <dl className="brief-handoff">
                        <dt>{t.stints.whereStopped}</dt>
                        <dd>{brief.lastHandoff.stoppedAt}</dd>
                        <dt>{t.stints.whatUnresolved}</dt>
                        <dd>{brief.lastHandoff.unresolved}</dd>
                        <dt>{t.stints.nextStep}</dt>
                        <dd>{brief.lastHandoff.nextStep}</dd>
                      </dl>
                    </blockquote>
                  ) : (
                    <p className="text-muted-foreground">{t.stints.noHandoffRecorded}</p>
                  )}
                </section>
              )}
              {(brief.developerNotes ?? []).length > 0 && (
                <section>
                  <h3>{t.stints.developerNotes}</h3>
                  {brief.developerNotes?.map((note) => (
                    <div key={note.id}>
                      <time dateTime={note.at}>
                        {language === "en"
                          ? note.at
                          : new Intl.DateTimeFormat(language, {
                              dateStyle: "medium",
                              timeStyle: "medium",
                            }).format(new Date(note.at))}
                      </time>
                      <CodeBlock className="brief-prompt">{note.text}</CodeBlock>
                    </div>
                  ))}
                </section>
              )}
              {(brief.lastHandoff || brief.changedPaths.length > 0) && (
                <section className="min-w-0">
                  <h3>{t.stints.changedPaths}</h3>
                  {brief.changedPaths.length ? (
                    <section
                      aria-label={t.stints.changedPaths}
                      className="max-h-40 overflow-auto font-mono"
                      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users can scroll this list independently.
                      tabIndex={0}
                    >
                      <ul>
                        {brief.changedPaths.map((path) => (
                          <li key={path}>
                            {path.endsWith("/workflow.yaml") && `${t.stints.changedWorkflow}: `}
                            {path.endsWith("/review.yaml") && `${t.stints.changedReview}: `}
                            <code>{path}</code>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : (
                    <p>{t.stints.none}</p>
                  )}
                  <p className="muted text-muted-foreground">{t.stints.filesWin}</p>
                </section>
              )}
              <section className="min-w-0">
                <Disclosure
                  className="[&_summary]:py-0 [&_summary_h3]:m-0"
                  label={<h3>{t.stints.fullPrompt}</h3>}
                >
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                    <Button onClick={copy}>
                      <Copy aria-hidden="true" /> {t.stints.copyPrompt}
                    </Button>
                  </div>
                  <span role="status" className="copy-status text-xs">
                    {copyStatus}
                  </span>
                  <CodeBlock className="brief-prompt whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                    {brief.prompt}
                  </CodeBlock>
                </Disclosure>
              </section>
            </>
          )}
        </div>
        <footer className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-border p-4 text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {starting && (
            <Button disabled={!stintId || cancelled} onClick={() => void preparationAction("stop")}>
              {t.stints.preparation.cancel}
            </Button>
          )}
          {starting && preparation?.phase === "confirm" && !cancelled && (
            <Button variant="primary" onClick={() => void preparationAction("confirm-agent")}>
              {t.stints.preparation.confirm}
            </Button>
          )}
          {starting && preparation?.phase !== "confirm" && (
            <Button variant="primary" disabled>
              {t.stints.starting}
            </Button>
          )}
          {!starting && (
            <Button variant="outline" onClick={onClose}>
              {t.planning.create.cancel}
            </Button>
          )}
          {!starting && (
            <Button
              variant="primary"
              disabled={!brief || !agent || starting || !!error || !!unavailable}
              onClick={() => void start()}
            >
              {startError || cancelled ? t.stints.preparation.retry : t.stints.start}
            </Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
