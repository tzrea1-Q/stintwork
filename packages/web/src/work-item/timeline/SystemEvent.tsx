// SPDX-License-Identifier: Apache-2.0
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { useLanguage } from "../../i18n/language";
import { AnimatedDisclosure } from "./AnimatedDisclosure";

export function SystemEvent({
  label,
  context,
  warning,
  children,
  className,
}: {
  label: ReactNode;
  context?: string;
  warning?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useLanguage();
  return (
    <AnimatedDisclosure
      className={className}
      label={
        <span
          data-system-event
          className="flex min-w-0 items-center gap-2 whitespace-nowrap text-sm text-muted-foreground"
        >
          {warning && (
            <TriangleAlert
              role="img"
              aria-label={t.conversation.event.warning}
              className="size-icon-sm shrink-0 text-attention-foreground"
            />
          )}
          {label}
          {context && (
            <span className="truncate" data-truncate title={context}>
              {context}
            </span>
          )}
        </span>
      }
    >
      <div className="min-w-0 space-y-1 py-2 text-sm wrap-anywhere">{children}</div>
    </AnimatedDisclosure>
  );
}
