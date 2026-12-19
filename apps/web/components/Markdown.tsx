"use client";

import { memo, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { IconCheck, IconCopy } from "./Icons";

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) return textOf((node as { props: { children?: ReactNode } }).props.children);
  return "";
}

export function CopyButton({ text, label, className = "" }: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-rail hover:text-ink ${className}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard not available (for example plain http on another device) */
        }
      }}
    >
      {done ? <IconCheck /> : <IconCopy />}
    </button>
  );
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const code = children as { props?: { className?: string; children?: ReactNode } } | undefined;
  const lang = /language-([\w+-]+)/.exec(code?.props?.className ?? "")?.[1] ?? "";
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-code">
      <div className="flex items-center justify-between border-b border-line pl-3 pr-1 text-xs text-muted">
        <span className="font-mono">{lang || "code"}</span>
        <CopyButton text={textOf(code?.props?.children).replace(/\n$/, "")} label="Copy code" />
      </div>
      <pre className="overflow-x-auto p-3 font-mono leading-relaxed">{children}</pre>
    </div>
  );
}

// Models that "think" wrap their reasoning in <think> tags; show it folded.
function splitThinking(text: string): { thinking: string; answer: string; open: boolean } {
  const start = text.indexOf("<think>");
  if (start !== 0 && text.slice(0, start).trim() !== "") return { thinking: "", answer: text, open: false };
  if (start < 0) return { thinking: "", answer: text, open: false };
  const end = text.indexOf("</think>");
  if (end < 0) return { thinking: text.slice(start + 7), answer: "", open: true };
  return { thinking: text.slice(start + 7, end), answer: text.slice(end + 8), open: false };
}

function Markdown({ text }: { text: string }) {
  const { thinking, answer, open } = splitThinking(text);
  return (
    <div className="md">
      {thinking.trim() && (
        <details className="rounded-lg border border-line px-3 py-2 text-sm text-muted" open={open}>
          <summary className="cursor-pointer select-none">{open ? "Thinking…" : "Thought process"}</summary>
          <div className="mt-2 whitespace-pre-wrap">{thinking.trim()}</div>
        </details>
      )}
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          table: ({ children }) => (
            <div className="tablewrap">
              <table>{children}</table>
            </div>
          ),
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
        }}
      >
        {answer}
      </ReactMarkdown>
    </div>
  );
}

export default memo(Markdown);
