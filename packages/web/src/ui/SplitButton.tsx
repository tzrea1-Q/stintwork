// SPDX-License-Identifier: Apache-2.0

import { ChevronDown } from "lucide-react";
import { forwardRef, type ReactNode } from "react";
import { Button } from "./Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./DropdownMenu";

export const SplitButton = forwardRef<
  HTMLButtonElement,
  {
    label: string;
    icon?: ReactNode;
    onClick: () => void;
    disabled?: boolean;
    busy?: boolean;
    menuLabel: string;
    items: { label: string; description?: string; onClick: () => void; disabled?: boolean }[];
  }
>(function SplitButton({ label, icon, onClick, disabled, busy, menuLabel, items }, ref) {
  return (
    <div className="inline-flex shrink-0 overflow-visible rounded-[14px] bg-primary text-primary-foreground">
      <Button
        ref={ref}
        variant="primary"
        size="sm"
        className="rounded-e-none whitespace-nowrap"
        disabled={disabled || busy}
        onClick={onClick}
      >
        {icon}
        {label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="primary"
            size="sm"
            className="rounded-s-none border-s border-s-primary-foreground/30 px-2"
            disabled={disabled || busy}
            aria-label={menuLabel}
          >
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-80">
          {items.map((item) => (
            <DropdownMenuItem
              key={item.label}
              aria-label={item.label}
              disabled={item.disabled}
              onSelect={item.onClick}
            >
              <span className="flex flex-col">
                <span>{item.label}</span>
                {item.description && (
                  <span className="whitespace-normal text-muted-foreground">
                    {item.description}
                  </span>
                )}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
});
