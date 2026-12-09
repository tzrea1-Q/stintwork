// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerBanner.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import type { ComponentProps } from "react";
import { cn } from "../ui/cn";

import { ChevronDown } from "lucide-react";

type ComposerBannerVariant = "default" | "error" | "info" | "success" | "warning";
const neutralOutline = "[--chat-composer-attached-outline:var(--border)]";
const variantColors: Record<ComposerBannerVariant, string> = {
  default: neutralOutline,
  info: neutralOutline,
  success: neutralOutline,
  warning:
    "[--chat-composer-attached-outline:color-mix(in_srgb,var(--attention)_28%,transparent)] [--chat-composer-attached-tint:color-mix(in_srgb,var(--attention)_8%,transparent)]",
  error:
    "[--chat-composer-attached-outline:color-mix(in_srgb,var(--destructive)_32%,transparent)] [--chat-composer-attached-tint:color-mix(in_srgb,var(--destructive)_8%,transparent)]",
};
function Surface({
  variant = "default",
  detached = false,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  variant?: ComposerBannerVariant;
  detached?: boolean;
}) {
  return (
    <div
      data-composer-banner-surface={detached ? "detached" : "attached"}
      data-variant={variant}
      className={cn(
        "[--chat-composer-attached-surface:var(--card)]",
        "relative isolate border-0 bg-transparent shadow-none [--chat-composer-attached-tint:transparent]",
        variantColors[variant],
        detached
          ? "rounded-2xl [--chat-composer-attachment-overlap:0] before:rounded-2xl"
          : // Bleed the mask 1px past the seam to cover Chromium's fractional-pixel backdrop loss.
            "rounded-t-2xl [--chat-composer-attachment-overlap:var(--banner-overlap)] before:rounded-t-2xl before:mask-t-from-transparent before:mask-t-from-4 before:mask-t-to-black before:mask-t-to-4",
        "before:pointer-events-none before:absolute before:inset-0 before:-z-1",
        "before:bg-card before:bg-linear-to-b before:from-(--chat-composer-attached-tint) before:to-(--chat-composer-attached-tint)",
        className,
      )}
      {...props}
    >
      {children}
      <span
        aria-hidden="true"
        data-slot="composer-banner-outline"
        className={cn(
          "pointer-events-none absolute inset-0 z-30 rounded-[inherit] border border-(--chat-composer-attached-outline)",
          !detached && "mask-t-from-transparent mask-t-from-4 mask-t-to-black mask-t-to-4",
        )}
      />
    </div>
  );
}

function Attachment({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-banner-attachment"
      className={cn(
        "mx-auto flex min-h-min flex-col -mb-(--banner-overlap) w-[calc(100%-2*var(--chat-composer-drawer-inset))]",
        // Only the banner touching the composer gets the dark seam shade; stacked ones would band.
        "[&:has(+[data-slot=composer-banner-attachment])]:[--chat-composer-attached-seam:transparent]",
        "[&+[data-slot=composer-banner-attachment]_[data-composer-banner-surface=attached]]:rounded-none [&+[data-slot=composer-banner-attachment]_[data-composer-banner-surface=attached]]:before:rounded-none [&+[data-slot=composer-banner-attachment]_[data-slot=composer-banner-outline]]:border-t-0 [&+[data-slot=composer-banner-attachment]_[data-composer-banner-surface=attached]]:[--composer-banner-corner-top:var(--control-radius)]",
        className,
      )}
      {...props}
    />
  );
}

function Root({
  className,
  density = "default",
  variant = "default",
  width = "fill",
  ...props
}: ComponentProps<typeof Surface> & {
  density?: "default" | "comfortable" | "spacious";
  width?: "fill" | "content";
}) {
  return (
    <Surface
      className={cn(
        "flex min-h-min min-w-0 flex-col overflow-clip px-(--composer-banner-padding-inline) py-(--composer-banner-padding-block) after:block after:shrink-0 after:h-(--chat-composer-attachment-overlap) text-xs/4 [--composer-banner-corner-top:var(--radius-xl)] [--composer-banner-icon-column:--spacing(7)] [--composer-banner-padding-inline:--spacing(1)] [--composer-banner-padding-block:--spacing(1)] sm:[--composer-banner-icon-column:--spacing(6)]",
        density === "comfortable" && "[--composer-banner-padding-block:--spacing(1.25)]",
        density === "spacious" &&
          "[--composer-banner-padding-inline:--spacing(3)] [--composer-banner-padding-block:--spacing(3)]",
        width === "content" ? "w-fit max-w-full flex-none" : "@container",
        // A corner button nests inside the banner's radius only when the padding
        // is tight; spacious padding already leaves the default radius concentric.
        // Joined cards have a square top, and only detached cards round the bottom.
        density !== "spacious" && [
          "[&>[data-composer-banner-row]:first-child>[data-slot=composer-banner-actions]>[data-slot=button]:last-child]:rounded-se-(--composer-banner-corner-top)",
          "[&>[data-composer-banner-row]:first-child>[data-slot=composer-banner-actions]>:last-child>[data-slot=button]:last-of-type]:rounded-se-(--composer-banner-corner-top)",
          "[&>:first-child>[data-composer-banner-row]:first-child>[data-slot=composer-banner-actions]>[data-slot=button]:last-child]:rounded-se-(--composer-banner-corner-top)",
          "data-[composer-banner-surface=detached]:[&>[data-composer-banner-row]:first-child:nth-last-child(2)>[data-slot=composer-banner-actions]>[data-slot=button]:last-child]:rounded-ee-xl",
          "data-[composer-banner-surface=detached]:[&>[data-composer-banner-row]:first-child:nth-last-child(2)>[data-slot=composer-banner-actions]>:last-child>[data-slot=button]:last-of-type]:rounded-ee-xl",
        ],
        className,
      )}
      data-slot="composer-banner"
      data-composer-banner-width={width}
      variant={variant}
      {...props}
    />
  );
}

function Row({
  className,
  layout = "inline",
  ...props
}: ComponentProps<"div"> & {
  layout?: "inline" | "wrap-actions" | "approval";
}) {
  const rowProps = {
    className: cn(
      "group/banner-row grid shrink-0 min-h-(--composer-banner-icon-column) w-full min-w-0 grid-cols-[var(--composer-banner-icon-column)_minmax(0,1fr)_auto] items-center gap-x-1 text-start",
      "not-has-[>[data-slot=composer-banner-actions]]:grid-cols-[var(--composer-banner-icon-column)_minmax(0,1fr)]",
      "[&:is(button)]:cursor-pointer [&:is(button)]:rounded-xl [&:is(button)]:hover:bg-foreground/5 [&:is(button)]:focus-visible:outline-2 [&:is(button)]:focus-visible:-outline-offset-2 [&:is(button)]:focus-visible:outline-ring",
      layout === "wrap-actions" &&
        "flex flex-wrap *:data-[slot=composer-banner-content]:max-w-[calc(100%-var(--composer-banner-icon-column)-var(--spacing))] *:data-[slot=composer-banner-content]:grow",
      layout === "approval" && "items-start gap-x-2 gap-y-3",
      className,
    ),
    "data-composer-banner-row": "true",
    "data-composer-banner-layout": layout,
  };
  return <div {...rowProps} {...props} />;
}

function Icon({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      aria-hidden
      data-slot="composer-banner-icon"
      className={cn(
        "col-start-1 row-start-1 flex w-(--composer-banner-icon-column) min-w-0 flex-none items-center justify-center text-muted-foreground [&>svg]:size-3",
        "group-data-[composer-banner-layout=approval]/banner-row:pt-0.5 group-data-[composer-banner-layout=approval]/banner-row:text-attention-foreground group-data-[variant=error]/banner-row:text-destructive group-data-[composer-banner-layout=approval]/banner-row:[&>svg]:size-4",
        "[[data-variant=error]_&]:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

function Content({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="composer-banner-content"
      className={cn(
        "col-start-2 row-start-1 flex min-w-0 items-center gap-1 *:data-[slot=composer-banner-separator]:mx-0",
        "approval-content",
        "group-not-has-[>[data-slot=composer-banner-icon]]/banner-row:col-[1/3] group-not-has-[>[data-slot=composer-banner-icon]]/banner-row:ps-2 sm:group-not-has-[>[data-slot=composer-banner-icon]]/banner-row:ps-1.5",
        "group-not-has-[>[data-slot=composer-banner-icon],>[data-slot=composer-banner-actions]]/banner-row:pe-2 sm:group-not-has-[>[data-slot=composer-banner-icon],>[data-slot=composer-banner-actions]]/banner-row:pe-1.5",
        className,
      )}
      {...props}
    />
  );
}

function Separator() {
  return (
    <span
      aria-hidden
      data-slot="composer-banner-separator"
      className="mx-1 inline-block flex-none text-muted-foreground/40"
    >
      ·
    </span>
  );
}

function Actions({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="composer-banner-actions"
      className={cn(
        "col-start-3 row-start-1 flex flex-wrap items-center justify-end gap-1",
        "group-data-[composer-banner-layout=approval]/banner-row:self-center group-data-[composer-banner-layout=approval]/banner-row:gap-1.5 approval-actions",
        "group-data-[composer-banner-layout=wrap-actions]/banner-row:ms-auto",
        className,
      )}
      {...props}
    />
  );
}

function Scroll({ className, ...props }: ComponentProps<"div">) {
  return <div data-banner-scroll className={cn("min-w-0", className)} {...props} />;
}

function Count({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex min-w-(--composer-banner-icon-column,1em) flex-none justify-center font-medium text-muted-foreground tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

function Body({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("min-w-0 ps-8 sm:ps-7", className)} {...props} />;
}

function ToggleIcon({ expanded }: { expanded: boolean }) {
  return <ChevronDown aria-hidden className={cn("size-3.5", !expanded && "rotate-180")} />;
}

export const ComposerBanner = {
  Surface,
  Attachment,
  Root,
  Row,
  Icon,
  Content,
  Separator,
  Actions,
  Body,
  Scroll,
  Count,
  ToggleIcon,
};
