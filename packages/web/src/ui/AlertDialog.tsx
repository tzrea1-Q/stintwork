// SPDX-License-Identifier: Apache-2.0
import { AlertDialog as Primitive } from "radix-ui";
import type { ComponentPropsWithoutRef } from "react";

export const AlertDialog = Primitive.Root;
export const AlertDialogCancel = Primitive.Cancel;
export const AlertDialogTitle = Primitive.Title;
export function AlertDialogContent(props: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-50 bg-backdrop" />
      <Primitive.Content
        className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-32px)] w-lg max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-auto break-words rounded-[22px] border border-border bg-card p-6 text-sm text-foreground shadow-overlay"
        {...props}
      />
    </Primitive.Portal>
  );
}
