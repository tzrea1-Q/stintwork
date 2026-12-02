// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import type { WorkflowDefinitions } from "@stintwork/core";
import type { BoardWorkItem } from "../../WorkItemCard";
import { developerRequests } from "./queue";

/** Find persisted progress for stints that do not otherwise create a close request. */
export function useCloseStageProgress(
  items: readonly BoardWorkItem[],
  workflows: WorkflowDefinitions,
  checkAll = false,
) {
  const candidates = items.flatMap((item) => {
    if (
      !item.stage ||
      (!checkAll &&
        developerRequests(item, workflows).some((request) => request.kind === "close-stage"))
    )
      return [];
    return [
      {
        slug: item.slug,
        stage: item.stage,
        activeId: item.activeStint?.id,
        activeStatus: item.activeStint?.status,
        stintId: item.stints.find((stint) => stint.stage === item.stage)?.id,
      },
    ];
  });
  const key = JSON.stringify(candidates);
  const [result, setResult] = useState<{ key: string; found: Set<string> }>(() => ({
    key: "",
    found: new Set(),
  }));
  useEffect(() => {
    const controller = new AbortController();
    const entries = JSON.parse(key) as { slug: string; stage: string }[];
    void Promise.all(
      entries.map(async ({ slug, stage }) => {
        try {
          const response = await fetch(`/api/work-items/${encodeURIComponent(slug)}/close-stage`, {
            signal: controller.signal,
          });
          if (!response.ok) return null;
          const body = await response.json();
          const progress = body.progress;
          return progress && (progress.stage ?? body.stage) === stage ? slug : null;
        } catch {
          return null;
        }
      }),
    ).then((values) => {
      if (!controller.signal.aborted)
        setResult({
          key,
          found: new Set(values.filter((value): value is string => value !== null)),
        });
    });
    return () => controller.abort();
  }, [key]);
  return result.key === key ? result.found : new Set<string>();
}
