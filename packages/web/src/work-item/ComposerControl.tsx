// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerControl.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { ComponentProps } from "react";
import { cn } from "../ui/cn";
import { SelectField } from "../ui/SelectField";

export function ComposerSelectControl({ className, ...props }: ComponentProps<typeof SelectField>) {
  return (
    <SelectField
      {...props}
      className={cn(
        "h-7 min-h-0 w-auto gap-1 rounded-lg border-transparent bg-transparent px-1.5 py-0 text-base font-normal text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:h-6 sm:text-sm [&>span]:truncate [&_svg]:size-3.5",
        className,
      )}
    />
  );
}
