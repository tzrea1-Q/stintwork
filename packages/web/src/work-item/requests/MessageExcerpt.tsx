// SPDX-License-Identifier: Apache-2.0
import type { Stint } from "@stintwork/core";

export function MessageExcerpt({ stint, label }: { stint: Stint; label: string }) {
  const message = [...stint.events].reverse().find((event) => event.type === "message");
  // ponytail: simple inline Markdown only; use a Markdown AST for nested formatting.
  const excerpt =
    message?.type === "message"
      ? message.text
          .trim()
          .split(/\n\s*\n/)
          .at(-1)
          ?.replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
          .replace(/(^|\s)[#>*_`~]+/g, "$1")
          .replace(/[*_`~]+/g, "")
      : "";
  return (
    <>
      {excerpt && (
        <blockquote
          title={excerpt}
          className="line-clamp-4 whitespace-pre-wrap text-base text-foreground"
        >
          “{excerpt}”
        </blockquote>
      )}
      {message?.type === "message" && (
        <button
          type="button"
          className="self-start underline"
          onClick={() => {
            const row = document.getElementById(`message-${stint.id}-${message.id}`);
            row?.scrollIntoView({ block: "center" });
            row?.focus({ preventScroll: true });
          }}
        >
          {label}
        </button>
      )}
    </>
  );
}
