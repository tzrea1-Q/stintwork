// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ApprovalText.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../i18n/language";
import { approvalTextParts, type ApprovalTextPart } from "./approval-text-parts";

function Box({
  parts,
  label,
  detail,
  end,
  clipped,
}: {
  parts: readonly ApprovalTextPart[];
  label?: string;
  detail: string;
  end?: boolean;
  clipped: (value: boolean) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (end) node.scrollTop = node.scrollHeight;
    const measure = () => clipped(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [end, clipped]);
  return (
    <section
      ref={ref}
      aria-label={label}
      data-approval-detail={detail}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: The scrolling command must be keyboard accessible.
      tabIndex={0}
      className="block max-h-40 min-w-0 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-foreground wrap-anywhere [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
    >
      {parts.map((part, index) =>
        part.named ? (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: Text parts have no stable identity beyond their position.
            key={`${index}:${part.text}`}
            className="rounded-xs bg-attention-soft text-attention-foreground"
          >
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </section>
  );
}
export function ApprovalText({ text, label }: { text: string; label?: string }) {
  const { t } = useLanguage();
  const [clipped, setClipped] = useState(false);
  const [endClipped, setEndClipped] = useState(false);
  const { parts, tail, hiddenLength } = approvalTextParts(text);
  return (
    <div className="min-w-0 flex-1">
      <Box
        parts={parts}
        label={label}
        detail={hiddenLength ? "cut" : "complete"}
        clipped={setClipped}
      />
      {hiddenLength > 0 && (
        <>
          <span className="block font-sans text-xs text-attention-foreground">
            {t.conversation.approvalCut(hiddenLength)}
          </span>
          <Box parts={tail} detail="end" end clipped={setEndClipped} />
        </>
      )}
      {(clipped || endClipped) && (
        <span className="block font-sans text-xs text-attention-foreground">
          {t.conversation.approvalScroll}
        </span>
      )}
    </div>
  );
}
