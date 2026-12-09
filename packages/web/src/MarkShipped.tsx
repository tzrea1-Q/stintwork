// SPDX-License-Identifier: Apache-2.0
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CoreTextError, readResponseJson, useErrorText, useLanguage } from "./i18n/language";
import { Button } from "./ui/Button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./ui/Dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";

export function MarkShipped({
  slug,
  head,
  open: controlledOpen,
  onOpenChange,
  returnFocus,
}: {
  slug: string;
  head?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  returnFocus?: React.RefObject<HTMLButtonElement>;
}) {
  const { t } = useLanguage();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (value: boolean) => {
    setInternalOpen(value);
    onOpenChange?.(value);
  };
  const [commit, setCommit] = useState(head ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useErrorText();
  useEffect(() => {
    if (controlledOpen) {
      setCommit(head ?? "");
      setError("");
    }
  }, [controlledOpen, head, setError]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/work-items/${encodeURIComponent(slug)}/mark-shipped`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commit }),
      });
      const result = await readResponseJson(response);
      if (!response.ok) throw new CoreTextError(result, t.markShipped.error);
      setOpen(false);
      toast.success(t.markShipped.success);
    } catch (cause) {
      setError(cause instanceof Error ? cause : t.markShipped.error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next);
          if (next) {
            setCommit(head ?? "");
            setError("");
          }
        }
      }}
    >
      {controlledOpen === undefined && (
        <DialogTrigger asChild>
          <Button variant="secondary" size="sm">
            {t.markShipped.mark}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        onCloseAutoFocus={
          returnFocus
            ? (event) => {
                event.preventDefault();
                returnFocus.current?.focus();
              }
            : undefined
        }
        className="[&_label]:grid [&_label]:gap-1 [&_label]:text-sm [&_input]:w-full [&_input]:rounded-xl [&_input]:border [&_input]:border-border [&_input]:bg-card [&_input]:p-2"
      >
        <div className="flex items-center justify-between gap-3">
          <DialogTitle className="text-xl font-medium">{t.markShipped.mark}</DialogTitle>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t.markShipped.close}
                  disabled={busy}
                  onClick={() => setOpen(false)}
                >
                  <X aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.markShipped.close}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <DialogDescription className="text-muted-foreground">
          {t.markShipped.explanation}
        </DialogDescription>
        <form onSubmit={submit} className="mt-4 grid gap-3">
          <label>
            {t.markShipped.commit}
            <input
              className="min-w-0 font-mono"
              value={commit}
              onChange={(event) => setCommit(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="warning text-attention-foreground">
              {error}
            </p>
          )}
          <footer className="sticky bottom-0 flex flex-wrap justify-end gap-3 border-t border-border bg-card py-4">
            <DialogClose asChild>
              <Button variant="secondary" type="button" disabled={busy}>
                {t.markShipped.cancel}
              </Button>
            </DialogClose>
            <Button variant="primary" type="submit" disabled={busy}>
              {t.markShipped.confirm}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
