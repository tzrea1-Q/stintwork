// SPDX-License-Identifier: Apache-2.0
import { sourceLabel } from "../source-label";
import { kinds } from "../attention-kinds";
import { Button } from "../ui/Button";
import { Card, CardContent, CardHeader, CardTitle, Eyebrow } from "../ui/Card";
import { IconChip } from "../ui/IconChip";
import { Item, ItemContent, ItemMedia } from "../ui/Item";
import { attentionStageName, attentionTitle } from "../useAttentionAlerts";
import { RollingNumber } from "../ui/RollingNumber";
import type { CardProps } from "./types";

export function AttentionCard({ data, snapshot, t, language, onNeedsYou }: CardProps) {
  return (
    <>
      {data.attention.length > 0 && (
        <Card className="min-w-0">
          <CardHeader>
            <Eyebrow>{t.overview.eyebrows.attention}</Eyebrow>
            <CardTitle>
              {t.overview.attention}{" "}
              <span className="text-xs font-medium tabular-nums text-muted-foreground">
                <RollingNumber value={snapshot.attentionItems.length} />
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.attention.map((item) => {
              const name =
                snapshot.agents.find((agent) => agent.id === item.agent)?.displayName ??
                item.agent ??
                "";
              const title = attentionTitle(
                item,
                t,
                language,
                name,
                attentionStageName(item, snapshot, t),
              );
              const workItem = snapshot.workItems.find((entry) => entry.slug === item.workItem);
              const workTitle = workItem?.title;
              const source =
                item.ticket != null && item.stintId
                  ? sourceLabel(
                      t,
                      item.ticket,
                      item.stintId,
                      !!workItem?.github,
                      !!workItem?.stints.find((stint) => stint.id === item.stintId)?.cause
                        ?.ticketResolution,
                    )
                  : undefined;
              const rowTitle =
                workTitle && !title.includes(workTitle) ? `${title} · ${workTitle}` : title;
              const presentation = kinds[item.kind];
              return (
                <Item asChild key={item.id}>
                  <button
                    type="button"
                    className="text-left hover:bg-muted"
                    onClick={() => onNeedsYou(item.id)}
                  >
                    <ItemMedia>
                      <IconChip icon={presentation.icon} tone={presentation.tone} />
                    </ItemMedia>
                    <ItemContent className="min-w-0">
                      <span className="truncate" data-truncate title={rowTitle}>
                        {rowTitle}
                      </span>
                      {source && (
                        <span
                          className="truncate text-xs text-muted-foreground"
                          data-truncate
                          title={source}
                        >
                          {source}
                        </span>
                      )}
                    </ItemContent>
                  </button>
                </Item>
              );
            })}
            <Button onClick={() => onNeedsYou()}>{t.overview.openQueue}</Button>
          </CardContent>
        </Card>
      )}
    </>
  );
}
