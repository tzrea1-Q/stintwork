// SPDX-License-Identifier: Apache-2.0

import { settingOption, type ProjectSnapshot, type stintConfigOptions } from "@stintwork/core";
import { FileText, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { agentName } from "./agent-name";
import { en } from "./i18n/en";
import { CoreTextError, readResponseJson, useErrorText, useLanguage } from "./i18n/language";
import { stageName, workflowName } from "./i18n/workflow-names";
import { Button } from "./ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/Dialog";
import { Input } from "./ui/Input";
import { Item, ItemContent, ItemMedia } from "./ui/Item";
import { SelectField } from "./ui/SelectField";
import { Textarea } from "./ui/Textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";
import { ModelPicker, PermissionMenu } from "./work-item/ModelPicker";
import type { Choice } from "./work-item/useModelPreferences";

function errorFieldFor(cause: unknown): "title" | "slug" | "form" {
  const reason = cause instanceof CoreTextError ? cause.reasonMessage : null;
  const code = reason && typeof reason === "object" && "code" in reason ? reason.code : null;
  if (code === "workItem.titleSlug") return "slug";
  if (
    code === "creation.exists" ||
    code === "creation.existsInGit" ||
    code === "creation.invalidSlug"
  )
    return "slug";
  return "form";
}

export function CreateWorkItem({
  snapshot,
  open = true,
  onExitComplete,
  onClose,
  onCreated,
}: {
  snapshot: ProjectSnapshot;
  open?: boolean;
  onExitComplete?: () => void;
  onClose: () => void;
  onCreated: (slug?: string) => void;
}) {
  const { t } = useLanguage();
  const titleRef = useRef<HTMLInputElement>(null);
  const selectId = useId();
  const [title, setTitle] = useState("");
  const [editedSlug, setEditedSlug] = useState<string | null>(null);
  const [editingSlug, setEditingSlug] = useState(false);
  const [workflow, setWorkflow] = useState(Object.keys(snapshot.workflows)[0] ?? "");
  const definition = snapshot.workflows[workflow];
  const firstStage = definition?.stages[0];
  const [models, setModels] = useState<{
    agents: Record<string, { options: ReturnType<typeof stintConfigOptions> }>;
    lastChoice?: { agent: string; model: string };
  }>({ agents: {} });
  useEffect(() => {
    let live = true;
    void fetch("/api/agents/models")
      .then((response) => response.clone().json())
      .then((data) => {
        if (live && data?.agents) setModels(data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const [agentChoice, setAgentChoice] = useState<{ workflow: string; choice: Choice } | null>(null);
  const [pickedModelName, setPickedModelName] = useState<{
    agent: string;
    model: string;
    name: string;
  }>();
  const defaultAgent = firstStage?.agent ?? definition?.defaultAgent ?? "";
  const recent = models.lastChoice;
  const initialAgent =
    recent &&
    settingOption(models.agents[recent.agent]?.options ?? [], "model")?.options.some(
      (option) => option.value === recent.model,
    )
      ? recent.agent
      : defaultAgent;
  const choice =
    agentChoice?.workflow === workflow
      ? agentChoice.choice
      : {
          agent: initialAgent,
          model:
            initialAgent === recent?.agent
              ? recent.model
              : settingOption(models.agents[initialAgent]?.options ?? [], "model")?.currentValue,
          permissionLevel: snapshot.permissionLevel ?? ("edit-freely" as const),
        };
  const { agent, model, reasoning_effort, speed, permissionLevel } = choice;
  const modelName =
    (pickedModelName?.agent === agent && pickedModelName.model === model
      ? pickedModelName.name
      : undefined) ??
    settingOption(models.agents[agent]?.options ?? [], "model")?.options.find(
      (option) => option.value === model,
    )?.name ??
    model ??
    agentName(agent, snapshot.agents);
  const submission = useRef<{ input: string; id: string } | null>(null);
  const pending = useRef(false);
  const [milestone, setMilestone] = useState("");
  const [intent, setIntent] = useState("");
  const [preview, setPreview] = useState<{ input: string; slug: string } | null>(null);
  const [error, setError] = useErrorText();
  const [errorField, setErrorField] = useState<"title" | "slug" | "form">("form");
  const [saving, setSaving] = useState(false);
  const errorText = Object.entries(en.planning.create.errors).reduce(
    (message, [key, original]) =>
      message === original
        ? t.planning.create.errors[key as keyof typeof en.planning.create.errors]
        : message,
    error,
  );
  const validSlug =
    editedSlug === null ||
    (editedSlug.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(editedSlug));
  const input = JSON.stringify({
    title,
    workflow,
    milestone: milestone || null,
    intent,
    ...(editedSlug === null ? {} : { slug: editedSlug }),
  });
  const slug = validSlug && preview?.input === input ? preview.slug : null;

  useEffect(() => {
    setPreview(null);
    setErrorField("slug");
    setError("");
    if (!JSON.parse(input).title.trim() || !validSlug) return;
    const controller = new AbortController();
    let disposed = false;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/work-items/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: input,
          signal: controller.signal,
        });
        const result = await readResponseJson(response);
        if (!response.ok) throw new CoreTextError(result, en.planning.create.errors.preview);
        if (typeof result.slug !== "string" || !result.slug)
          throw new Error(en.planning.create.errors.invalidPreview);
        if (!disposed) setPreview({ input, slug: result.slug });
      } catch (cause) {
        if (!disposed) {
          setErrorField(errorFieldFor(cause));
          setError(cause instanceof Error ? cause : en.planning.create.errors.preview);
        }
      }
    }, 150);
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [input, validSlug, setError]);

  async function create(start: boolean) {
    if (pending.current || !slug) return;
    pending.current = true;
    setSaving(true);
    setErrorField("form");
    setError("");
    try {
      const identity = JSON.stringify([
        input,
        agent,
        model,
        reasoning_effort,
        speed,
        permissionLevel,
      ]);
      if (start && submission.current?.input !== identity)
        submission.current = { input: identity, id: crypto.randomUUID() };
      const response = await fetch("/api/work-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: start
          ? JSON.stringify({
              ...JSON.parse(input),
              start: {
                agent,
                model,
                reasoning_effort,
                speed,
                permissionLevel,
                startId: submission.current?.id,
              },
            })
          : input,
      });
      const result = await readResponseJson(response);
      if (!response.ok) throw new CoreTextError(result, en.planning.create.errors.save);
      if (typeof result.slug !== "string" || !result.slug)
        throw new Error(en.planning.create.errors.save);
      toast.success(`${t.actionToast.created} .scratch/${result.slug}/`);
      onCreated(start ? result.slug : undefined);
    } catch (cause) {
      setErrorField(errorFieldFor(cause));
      toast.error(t.actionToast.failed);
      setError(cause instanceof Error ? cause : en.planning.create.errors.save);
      setSaving(false);
      pending.current = false;
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent
        onExitComplete={onExitComplete}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
        className="create-work-item [&_label]:grid [&_label]:gap-1 [&_label]:text-sm"
        onEscapeKeyDown={(event) => {
          if (saving) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle className="text-xl font-medium">{t.planning.create.title}</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              {t.planning.create.description}
            </DialogDescription>
          </div>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t.planning.create.close}
                  onClick={onClose}
                  disabled={saving}
                >
                  <X aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.planning.create.close}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void create(true);
          }}
        >
          <fieldset disabled={saving} className="mt-5 grid min-w-0 gap-4">
            <label htmlFor={`${selectId}-title`}>
              {t.planning.create.titleLabel}
              <Input
                id={`${selectId}-title`}
                ref={titleRef}
                required
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            {error && errorField === "title" && (
              <p role="alert" className="warning text-attention-foreground">
                {errorText}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span role="status">
                {slug ? (
                  <code className="break-all">.scratch/{slug}/</code>
                ) : !title.trim() ? (
                  t.planning.create.enterTitle
                ) : validSlug && !error ? (
                  t.planning.create.checking
                ) : null}
              </span>
              {!editingSlug && title.trim() && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEditedSlug(editedSlug ?? slug ?? "");
                    setEditingSlug(true);
                  }}
                >
                  {t.slugInput.edit}
                </Button>
              )}
            </div>
            {editingSlug && (
              <>
                <label htmlFor={`${selectId}-slug`}>
                  {t.slugInput.label}
                  <Input
                    id={`${selectId}-slug`}
                    className="font-mono"
                    required
                    value={editedSlug ?? ""}
                    aria-invalid={!validSlug || undefined}
                    aria-describedby={`${selectId}-slug-hint`}
                    onChange={(event) => setEditedSlug(event.target.value)}
                  />
                </label>
                <span id={`${selectId}-slug-hint`} className="sr-only">
                  {t.slugInput.hint}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="ghost" onClick={() => setEditingSlug(false)}>
                    {t.slugInput.close}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setEditedSlug(null);
                      setEditingSlug(false);
                    }}
                  >
                    {t.slugInput.restore}
                  </Button>
                </div>
                {!validSlug && (
                  <p role="status" className="text-attention-foreground">
                    {t.slugInput.invalid}
                  </p>
                )}
              </>
            )}
            {error && errorField === "slug" && (
              <p role="alert" className="warning text-attention-foreground">
                {errorText}
              </p>
            )}
            {firstStage?.skill && (
              <div className="grid gap-1 text-sm">
                {t.stints.modelPicker.model}
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <ModelPicker
                    agents={snapshot.agents}
                    agentName={agentName(agent, snapshot.agents)}
                    value={choice}
                    onChange={(choice) => setAgentChoice({ workflow, choice })}
                    onModelNameChange={(agent, model, name) =>
                      setPickedModelName({ agent, model, name })
                    }
                    disabled={saving}
                    deferCatalog
                  />
                  <PermissionMenu
                    value={choice.permissionLevel}
                    onChange={(permissionLevel) =>
                      setAgentChoice({ workflow, choice: { ...choice, permissionLevel } })
                    }
                    disabled={saving}
                  />
                </div>
              </div>
            )}
            <label htmlFor={`${selectId}-workflow`}>
              {t.planning.create.workflow}
              <SelectField
                id={`${selectId}-workflow`}
                aria-label={t.planning.create.workflow}
                value={workflow}
                onValueChange={setWorkflow}
                disabled={saving}
                options={Object.values(snapshot.workflows).map((entry) => ({
                  value: entry.id,
                  label: workflowName(entry, t),
                }))}
              />
            </label>
            <label htmlFor={`${selectId}-milestone`}>
              {t.planning.create.milestone}
              <SelectField
                id={`${selectId}-milestone`}
                aria-label={t.planning.create.milestone}
                value={milestone}
                onValueChange={setMilestone}
                disabled={saving}
                options={[
                  { value: "", label: t.planning.create.noMilestone },
                  ...snapshot.milestones.map((entry) => ({ value: entry.id, label: entry.name })),
                ]}
              />
            </label>
            <label htmlFor={`${selectId}-intent`}>
              {t.planning.create.intent}
              <Textarea
                id={`${selectId}-intent`}
                rows={4}
                value={intent}
                onChange={(event) => setIntent(event.target.value)}
              />
            </label>
            {slug &&
              [
                `.scratch/${slug}/workflow.yaml`,
                ...(milestone ? [".stintwork/roadmap.md"] : []),
              ].map((path) => (
                <Item key={path} size="sm">
                  <ItemMedia>
                    <FileText aria-hidden="true" className="size-4" />
                  </ItemMedia>
                  <ItemContent>
                    <code className="break-all">{path}</code>
                  </ItemContent>
                </Item>
              ))}
            {error && errorField === "form" && (
              <p role="alert" className="warning text-attention-foreground">
                {errorText}
              </p>
            )}
            <footer className="sticky bottom-0 flex flex-wrap justify-end gap-3 border-t border-border bg-card py-4">
              <Button onClick={onClose}>{t.planning.create.cancel}</Button>
              {firstStage?.skill && (
                <Button type="button" disabled={!slug} onClick={() => void create(false)}>
                  {t.planning.create.submit}
                </Button>
              )}
              <Button variant="primary" type="submit" disabled={!slug}>
                {saving
                  ? t.planning.create.saving
                  : firstStage?.skill
                    ? t.planning.create.start(stageName(definition, firstStage, t), modelName)
                    : t.planning.create.submit}
              </Button>
            </footer>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
