// SPDX-License-Identifier: Apache-2.0
import { AnimatePresence, MotionGlobalConfig, m } from "motion/react";
import { Popover as Primitive } from "radix-ui";
import {
  type ComponentPropsWithoutRef,
  createContext,
  type ElementRef,
  forwardRef,
  useContext,
  useState,
} from "react";
import { cn } from "./cn";
import { useEscapeLayer } from "./escape-layers";
import { scale, spring, tween, useReducedMotionSafe } from "./motion";

const OpenContext = createContext({ open: true, close: () => {} });
export function Popover({
  open,
  defaultOpen = false,
  onOpenChange,
  ...props
}: ComponentPropsWithoutRef<typeof Primitive.Root>) {
  const [internalOpen, setOpen] = useState(defaultOpen);
  const currentOpen = open ?? internalOpen;
  return (
    <OpenContext.Provider
      value={{
        open: currentOpen,
        close: () => {
          setOpen(false);
          onOpenChange?.(false);
        },
      }}
    >
      <Primitive.Root
        {...props}
        open={currentOpen}
        onOpenChange={(next) => {
          setOpen(next);
          onOpenChange?.(next);
        }}
      />
    </OpenContext.Provider>
  );
}
export const PopoverTrigger = Primitive.Trigger;
export const PopoverClose = Primitive.Close;
export const PopoverAnchor = Primitive.Anchor;
export const PopoverContent = forwardRef<
  ElementRef<typeof Primitive.Content>,
  ComponentPropsWithoutRef<typeof Primitive.Content>
>(function PopoverContent({ className, children, sideOffset = 4, ...props }, ref) {
  const { open, close } = useContext(OpenContext);
  const handleEscape = useEscapeLayer(open, close);
  const reduced = useReducedMotionSafe();
  const hidden = reduced ? { opacity: 0 } : { opacity: 0, scale: scale.popover };
  return (
    <AnimatePresence>
      {open && (
        <Primitive.Portal forceMount>
          <Primitive.Content
            {...props}
            onEscapeKeyDown={(event) => {
              props.onEscapeKeyDown?.(event);
              handleEscape(event);
            }}
            ref={ref}
            forceMount
            asChild
            sideOffset={sideOffset}
            collisionPadding={17}
            avoidCollisions
            className={cn(
              "z-50 max-w-[calc(100vw-34px)] max-h-[var(--radix-popover-content-available-height)] overflow-auto break-words rounded-xl border border-border bg-card p-4 text-sm text-foreground shadow-overlay",
              className,
            )}
          >
            <m.div
              style={{ transformOrigin: "var(--radix-popover-content-transform-origin)" }}
              initial={MotionGlobalConfig.skipAnimations ? false : hidden}
              animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
              exit={{ ...hidden, transition: tween.dismiss }}
              transition={spring.pop}
            >
              {children}
            </m.div>
          </Primitive.Content>
        </Primitive.Portal>
      )}
    </AnimatePresence>
  );
});
