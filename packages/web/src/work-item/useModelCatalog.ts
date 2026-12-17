// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from "react";
import type { stintConfigOptions } from "@stintwork/core";
import { useLanguage } from "../i18n/language";

type Options = ReturnType<typeof stintConfigOptions>;
type Entry = {
  options: Options;
  effortsByModel: Record<string, Options[number]>;
  probedAt?: string;
};
export function useModelCatalog({
  fixedAgent,
  open,
  view,
  agent,
  advertisedLength,
  onView,
  defer = false,
}: {
  fixedAgent: boolean;
  open: boolean;
  view: string;
  agent: string;
  advertisedLength: number;
  onView: (agent: string) => void;
  defer?: boolean;
}) {
  const labels = useLanguage().t.stints.modelPicker;
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalog, setCatalog] = useState<Record<string, Entry>>({});
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");
  const [download, setDownload] = useState<{
    downloadBytes?: number;
    source?: "installed" | "bundled";
    adapterVersion?: string;
  }>();
  const searched = useRef(new Set<string>());
  const readCatalog = useRef(false);
  const loadGeneration = useRef(0);
  const load = useCallback(
    async (agent: string, confirm = false, quiet = false) => {
      const generation = ++loadGeneration.current;
      if (!quiet) {
        setLoading(true);
        setFailure("");
        setDownload(undefined);
      }
      try {
        const response = await fetch(`/api/agents/${encodeURIComponent(agent)}/models`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm, ...(quiet ? { quiet: true } : {}) }),
        });
        const result = await response.json();
        if (generation !== loadGeneration.current) return;
        if (response.ok) {
          if (result.catalog) setCatalog((old) => ({ ...old, [agent]: result.catalog }));
        } else if (quiet) return;
        else if (result.code === "download-required") setDownload(result.download);
        else
          setFailure(
            result.code === "login-required"
              ? labels.loginRequired
              : result.code === "missing-cli"
                ? labels.missingCli
                : labels.failed,
          );
      } catch {
        if (!quiet && generation === loadGeneration.current) setFailure(labels.failed);
      } finally {
        if (!quiet && generation === loadGeneration.current) setLoading(false);
      }
    },
    [labels.failed, labels.loginRequired, labels.missingCli],
  );
  useEffect(() => {
    if (((fixedAgent || defer) && !open) || readCatalog.current) return;
    readCatalog.current = true;
    void (async () => {
      try {
        const response = await fetch("/api/agents/models");
        const body = await response.json();
        setCatalog((current) => ({ ...(body.agents ?? {}), ...current }));
      } catch {
        // Catalog availability must never prevent opening the brief.
      } finally {
        setCatalogReady(true);
      }
    })();
  }, [fixedAgent, open, defer]);
  function browse(agent: string) {
    loadGeneration.current++;
    setDownload(undefined);
    setFailure("");
    setLoading(false);
    onView(agent);
  }
  useEffect(() => {
    if (!open || !catalogReady || view === "favourites" || searched.current.has(view)) return;
    searched.current.add(view);
    if (fixedAgent && view === agent && advertisedLength) return;
    const entry = catalog[view];
    if (!entry) void load(view);
    else if (!entry.probedAt) void load(view, false, true);
  }, [open, view, load, catalog, fixedAgent, agent, advertisedLength, catalogReady]);
  return { catalogReady, catalog, loading, failure, download, load, browse, searched };
}
