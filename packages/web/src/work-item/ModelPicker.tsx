// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ProviderModelPicker.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ModelPickerContent.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ModelPickerSidebar.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ModelListRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import { ChevronDown, LoaderCircle, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  settingOption,
  type AgentProfile,
  type PermissionLevel,
  type StintSetting,
  type stintConfigOptions,
} from "@stintwork/core";
import { useLanguage } from "../i18n/language";
import { AgentIcon } from "../ui/AgentIcon";
import { Button } from "../ui/Button";
import { TooltipProvider } from "../ui/Tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/Popover";
import { ModelPickerRail } from "./ModelPickerRail";
import { ModelPickerEffort } from "./ModelPickerEffort";
import { ModelListRow } from "./ModelListRow";
import { ModelPickerList } from "./ModelPickerList";
import { useModelCatalog } from "./useModelCatalog";
import { ModelPickerFooter } from "./ModelPickerFooter";
import { recentModelChoice, useModelPreferences, type Choice } from "./useModelPreferences";
export { recentModelChoice } from "./useModelPreferences";
export { PermissionMenu } from "./ModelPickerFooter";

type Options = ReturnType<typeof stintConfigOptions>;

export function ModelPicker({
  agents,
  value,
  onChange,
  fixedAgent = false,
  disabled = false,
  advertised = [],
  agentName,
  deferCatalog = false,
  pendingDescription,
  onModelNameChange,
}: {
  agents: readonly AgentProfile[];
  value: Choice;
  onChange: (value: Choice) => void;
  fixedAgent?: boolean;
  disabled?: boolean;
  advertised?: Options;
  agentName?: string;
  deferCatalog?: boolean;
  pendingDescription?: string;
  onModelNameChange?: (agent: string, model: string, name: string) => void;
}) {
  const { t } = useLanguage();
  const labels = t.stints.modelPicker;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(value.agent);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const { prefs, remember: saveChoice, toggle: toggleFavourite } = useModelPreferences();
  const { catalogReady, catalog, loading, failure, download, load, browse, searched } =
    useModelCatalog({
      fixedAgent,
      open,
      view,
      agent: value.agent,
      advertisedLength: advertised.length,
      onView: setView,
      defer: deferCatalog,
    });
  const list = useRef<HTMLDivElement>(null);
  const effortList = useRef<HTMLDivElement>(null);
  const focusEffort = useRef(false);
  const rail = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selectedAgent = agents.find((agent) => agent.id === value.agent);
  const viewedAgent = agents.find((agent) => agent.id === view);
  const contextAgent = value.agent;
  const options = advertised.length ? advertised : (catalog[value.agent]?.options ?? []);
  const modelOption = settingOption(options, "model");
  const viewedOptions =
    view === value.agent && advertised.length ? advertised : (catalog[view]?.options ?? []);
  const viewedModelOption = settingOption(viewedOptions, "model");
  const selectedModel = value.model ?? modelOption?.currentValue;
  const effortOption =
    (selectedModel && catalog[contextAgent]?.effortsByModel[selectedModel]) ||
    settingOption(options, "reasoning_effort");
  const speedOption = settingOption(options, "speed");
  const name =
    modelOption?.options.find((entry) => entry.value === selectedModel)?.name ??
    selectedModel ??
    selectedAgent?.displayName ??
    agentName ??
    value.agent;
  const effortName = effortOption?.options.find(
    (entry) => entry.value === (value.reasoning_effort ?? effortOption.currentValue),
  );
  useEffect(() => {
    if (!focusEffort.current) return;
    focusEffort.current = false;
    effortList.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  });
  const models = (viewedModelOption?.options ?? [{ value: "", name: labels.defaultModel }]).filter(
    (entry) => entry.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  function remember(next: Choice) {
    saveChoice(next);
    onChange(next);
  }
  function change(setting: StintSetting, next: string) {
    if (setting === "permissionLevel")
      remember({ ...value, permissionLevel: next as PermissionLevel });
    else remember({ ...value, agent: contextAgent, [setting]: next });
  }
  const visibleModels =
    view === "favourites"
      ? prefs.favourites.flatMap((item) => {
          const [agent, model] = item.split("\u0000");
          if (fixedAgent && agent !== value.agent) return [];
          const option = settingOption(
            agent === value.agent && advertised.length
              ? advertised
              : (catalog[agent]?.options ?? []),
            "model",
          )?.options.find((choice) => choice.value === model);
          return option?.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())
            ? [{ ...option, agent }]
            : [];
        })
      : models.map((model) => ({ ...model, agent: view }));
  const selectedIndex = visibleModels.findIndex(
    (model) => model.agent === value.agent && model.value === selectedModel,
  );
  useEffect(() => {
    if (!open || query) return;
    setHighlight(Math.max(0, selectedIndex));
    if (selectedIndex >= 0)
      queueMicrotask(() =>
        list.current
          ?.querySelector(`#model-option-${selectedIndex}`)
          ?.scrollIntoView?.({ block: "nearest" }),
      );
  }, [open, query, selectedIndex]);
  useEffect(() => {
    if (
      fixedAgent ||
      !catalogReady ||
      !value.model ||
      !modelOption ||
      modelOption.options.some((item) => item.value === value.model)
    )
      return;
    onChange({ ...value, model: undefined, reasoning_effort: undefined });
  }, [catalogReady, fixedAgent, modelOption, onChange, value]);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setView(value.agent);
          setQuery("");
          searched.current.clear();
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          ref={trigger}
          disabled={disabled || (!selectedAgent && !agentName)}
          aria-label={labels.model}
          aria-describedby={pendingDescription}
          className={`inline-flex h-7 min-w-0 max-w-full items-center gap-1 rounded-md border px-2 text-base hover:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none sm:max-w-70 ${fixedAgent ? "border-transparent" : "shrink-0 border-border"}`}
        >
          <span className="shrink-0">
            <AgentIcon
              agent={value.agent}
              name={selectedAgent?.displayName ?? agentName ?? value.agent}
            />
          </span>
          <span
            className="max-w-56 min-w-0 truncate font-medium"
            data-truncate
            title={selectedAgent || agentName ? name : "…"}
          >
            {selectedAgent || agentName ? name : "…"}
          </span>
          {effortName && (
            <span className="shrink-0 whitespace-nowrap text-muted-foreground">
              {effortName.value === "xhigh" ? "Extra High" : effortName.name}
            </span>
          )}
          {(value.speed ?? speedOption?.currentValue) === "on" && (
            <Zap className="size-3.5" aria-label={labels.fast} />
          )}
          {pendingDescription && (
            <span
              data-pending-mark
              title={t.conversation.settingsNextTurn}
              className="size-1.5 shrink-0 rounded-full bg-attention"
            >
              <span className="sr-only">{t.conversation.settingsNextTurn}</span>
            </span>
          )}
          {!fixedAgent && <ChevronDown className="size-3.5 shrink-0" />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={fixedAgent ? "top" : "bottom"}
        align={fixedAgent ? "end" : "start"}
        collisionBoundary={
          fixedAgent || window.innerWidth < 640
            ? undefined
            : (trigger.current?.closest<HTMLElement>('[role="dialog"]') ?? undefined)
        }
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          search.current?.focus();
        }}
        className="w-(--model-picker-width) max-w-(--radix-popover-content-available-width) overflow-y-auto p-0 sm:overflow-hidden"
      >
        <TooltipProvider>
          <div className="flex min-h-0 flex-wrap sm:h-86.5 sm:flex-nowrap">
            <ModelPickerRail
              agents={agents}
              fixedAgent={fixedAgent}
              selected={value.agent}
              view={view}
              onView={browse}
              rail={rail}
              search={search}
            />
            <ModelPickerList
              query={query}
              setQuery={setQuery}
              highlight={highlight}
              setHighlight={setHighlight}
              count={visibleModels.length}
              search={search}
              list={list}
              rail={rail}
              effort={effortList}
              status={
                <div className="space-y-2 px-2 py-2 text-base text-muted-foreground">
                  {!visibleModels.length && (
                    <p className="text-muted-foreground">{labels.noResults}</p>
                  )}
                  {loading && (
                    <p role="status" className="flex items-center gap-2">
                      <LoaderCircle className="size-4 animate-spin" />
                      {labels.loading}
                    </p>
                  )}
                  {download && (
                    <div>
                      <p>
                        {viewedAgent?.displayName} ·{" "}
                        {download.source ? t.stints.preparation[download.source] : ""} ·{" "}
                        {t.stints.preparation.adapter} {download.adapterVersion}
                      </p>
                      <p>
                        {labels.download(
                          download.downloadBytes
                            ? `${Math.ceil(download.downloadBytes / 1024 / 1024)} MB`
                            : "",
                        )}
                      </p>
                      <Button variant="outline" size="sm" onClick={() => void load(view, true)}>
                        {labels.load}
                      </Button>
                    </div>
                  )}
                  {failure && (
                    <div role="alert">
                      <p>{failure}</p>
                      <Button variant="outline" size="sm" onClick={() => void load(view)}>
                        {labels.retry}
                      </Button>
                      {viewedAgent?.capabilities.authenticationRequired.loginCommand && (
                        <code className="block break-all">
                          {viewedAgent.capabilities.authenticationRequired.loginCommand}
                        </code>
                      )}
                    </div>
                  )}
                </div>
              }
            >
              {visibleModels.map((model, index) => {
                const favourite = `${model.agent}\u0000${model.value}`;
                const active =
                  model.agent === value.agent && (model.value || undefined) === selectedModel;
                return (
                  <ModelListRow
                    key={favourite}
                    agent={model.agent}
                    name={model.name}
                    index={index}
                    active={active}
                    highlighted={index === highlight}
                    favourite={prefs.favourites.includes(favourite)}
                    select={() => {
                      onModelNameChange?.(model.agent, model.value, model.name);
                      focusEffort.current = true;
                      const recent =
                        model.agent === value.agent ? value : recentModelChoice(model.agent);
                      const effort = catalog[model.agent]?.effortsByModel[model.value];
                      remember({
                        ...value,
                        agent: model.agent,
                        model: model.value || undefined,
                        reasoning_effort:
                          recent.reasoning_effort &&
                          (!effort ||
                            effort.options.some((item) => item.value === recent.reasoning_effort))
                            ? recent.reasoning_effort
                            : undefined,
                        speed:
                          recent.speed &&
                          (!settingOption(
                            model.agent === value.agent && advertised.length
                              ? advertised
                              : (catalog[model.agent]?.options ?? []),
                            "speed",
                          ) ||
                            settingOption(
                              model.agent === value.agent && advertised.length
                                ? advertised
                                : (catalog[model.agent]?.options ?? []),
                              "speed",
                            )?.options.some((item) => item.value === recent.speed))
                            ? recent.speed
                            : undefined,
                      });
                      setView(model.agent);
                      queueMicrotask(() =>
                        effortList.current
                          ?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
                          ?.focus(),
                      );
                    }}
                    toggle={() => toggleFavourite(favourite)}
                  />
                );
              })}
            </ModelPickerList>

            <ModelPickerEffort
              option={effortOption}
              selected={value.reasoning_effort}
              name={name}
              change={(next) => change("reasoning_effort", next)}
              list={effortList}
              search={search}
            />
          </div>
          <ModelPickerFooter
            option={speedOption}
            speed={value.speed}
            level={value.permissionLevel}
            changeSpeed={(next) => change("speed", next)}
            changePermission={(next) => change("permissionLevel", next)}
          />
        </TooltipProvider>
      </PopoverContent>
    </Popover>
  );
}
