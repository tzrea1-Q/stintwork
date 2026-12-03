// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MarkdownCodeBlock.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MarkdownCodeBlock.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/HighlightedCodeLines.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MarkdownTable.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import { Copy, WrapText } from "lucide-react";
import {
  Fragment,
  isValidElement,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { subscribeAppearance } from "../appearance";
import { useLanguage } from "../i18n/language";
import { Button } from "./Button";
import { CodeBlock } from "./CodeBlock";
import { cn } from "./cn";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./Tooltip";
import type { highlight } from "./highlight";

type Tokens = Awaited<ReturnType<typeof highlight>>;
function Action({
  label,
  children,
  onClick,
  pressed,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            aria-pressed={pressed}
            onClick={onClick}
          >
            {children}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
function Fence({ children, streaming }: { children: ReactNode; streaming: boolean }) {
  const { t } = useLanguage();
  const [wrap, setWrap] = useState(false);
  const [highlighted, setHighlighted] = useState<{
    code: string;
    language: string;
    dark: boolean;
    tokens: Tokens;
  }>();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const dark = useSyncExternalStore(
    subscribeAppearance,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
  const codeElement = isValidElement<{ className?: string; children?: ReactNode }>(children)
    ? children
    : null;
  const code = typeof codeElement?.props.children === "string" ? codeElement.props.children : "";
  const language = /(?:^|\s)language-([^\s]+)/.exec(codeElement?.props.className ?? "")?.[1] ?? "";
  useEffect(() => {
    let active = true;
    if (language && !streaming)
      void import("./highlight")
        .then(({ highlight }) => highlight(code, language, dark))
        .then((value) => {
          if (active) setHighlighted({ code, language, dark, tokens: value });
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [code, language, dark, streaming]);
  const tokens =
    !streaming &&
    highlighted?.code === code &&
    highlighted.language === language &&
    highlighted.dark === dark
      ? highlighted.tokens
      : null;
  let position = 0;
  const lines = tokens?.map((line, index) => {
    const lineKey = position;
    const spans = line.map((token) => {
      const tokenKey = position;
      position += token.content.length;
      return (
        <span key={tokenKey} style={{ color: token.color }}>
          {token.content}
        </span>
      );
    });
    position++;
    return (
      <Fragment key={lineKey}>
        {spans}
        {index < tokens.length - 1 ? "\n" : ""}
      </Fragment>
    );
  });
  async function copy() {
    try {
      await navigator.clipboard.writeText(code.replace(/\n$/, ""));
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
    }
  }
  return (
    <div className="my-3 min-w-0 overflow-hidden rounded-md border border-border bg-muted/30">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 text-xs text-muted-foreground">
        <span>{language || t.codeBlock}</span>
        <span className="flex items-center">
          <Action
            label={wrap ? t.unwrapCode : t.wrapCode}
            pressed={wrap}
            onClick={() => setWrap(!wrap)}
          >
            <WrapText aria-hidden="true" />
          </Action>
          <Action label={copied ? t.stints.copied : t.copyCode} onClick={() => void copy()}>
            <Copy aria-hidden="true" />
          </Action>
        </span>
      </div>
      {copyError && (
        <p role="alert" className="px-3 text-xs text-destructive">
          {t.copyFailed}
        </p>
      )}
      <CodeBlock
        className={cn(
          "my-0 rounded-none border-0 bg-transparent",
          wrap && "whitespace-pre-wrap break-words [overflow-wrap:anywhere]",
        )}
      >
        <code
          className={codeElement?.props.className}
          data-highlighted={tokens ? "true" : undefined}
        >
          {lines ?? (codeElement ? code : children)}
        </code>
      </CodeBlock>
    </div>
  );
}
function Table({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const ref = useRef<HTMLTableElement>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  async function copy() {
    const rows = [...(ref.current?.rows ?? [])]
      .map((row) => [...row.cells].map((cell) => cell.textContent?.trim() ?? "").join("\t"))
      .join("\n");
    try {
      await navigator.clipboard.writeText(rows);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
    }
  }
  return (
    <div className="my-3 min-w-0">
      <div className="max-w-full overflow-x-auto">
        <table ref={ref}>{children}</table>
      </div>
      {copyError && (
        <p role="alert" className="text-xs text-destructive">
          {t.copyFailed}
        </p>
      )}
      <div className="flex justify-end">
        <Action label={copied ? t.stints.copied : t.copyTable} onClick={() => void copy()}>
          <Copy aria-hidden="true" />
        </Action>
      </div>
    </div>
  );
}
export function Markdown({
  children,
  className,
  streaming = false,
}: {
  children: string;
  className?: string;
  streaming?: boolean;
}) {
  return (
    <div
      className={cn(
        "markdown min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere] [&_[data-markdown-heading]]:my-5 [&_[data-markdown-heading]]:font-semibold [&_[data-markdown-heading=h1]]:text-xl [&_[data-markdown-heading=h2]]:text-lg [&_[data-markdown-heading=h3]]:text-base [&_:is(p,ul,ol,blockquote)]:my-3 [&_:is(ul,ol)]:pl-5 [&_ul]:list-disc [&_ol]:list-decimal [&_.contains-task-list]:list-none [&_input[type=checkbox]]:mr-2 [&_input[type=checkbox]]:accent-primary [&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1 [&_code]:text-xs [&_table]:w-full [&_table]:border-collapse [&_tr]:border-b [&_tr]:border-border [&_th]:bg-muted/30 [&_th]:font-medium [&_:is(th,td)]:px-3 [&_:is(th,td)]:py-2 [&_:is(th,td)]:text-left [&_blockquote]:border-l-2 [&_blockquote]:border-ring [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_a]:text-accent-foreground [&_a]:underline [&_a]:underline-offset-4",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          h1: ({ children }) => <h3 data-markdown-heading="h1">{children}</h3>,
          h2: ({ children }) => <h4 data-markdown-heading="h2">{children}</h4>,
          h3: ({ children }) => <h5 data-markdown-heading="h3">{children}</h5>,
          h4: ({ children }) => <h6 data-markdown-heading="h4">{children}</h6>,
          h5: ({ children }) => <h6 data-markdown-heading="h5">{children}</h6>,
          h6: ({ children }) => <h6 data-markdown-heading="h6">{children}</h6>,
          pre: ({ children }) => <Fence streaming={streaming}>{children}</Fence>,
          table: ({ children }) => <Table>{children}</Table>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
