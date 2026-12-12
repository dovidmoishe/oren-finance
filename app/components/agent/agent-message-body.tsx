import { Fragment } from "react";
import {
  parseAgentMessage,
  parseInlines,
  type AgentBlock,
  type AgentInline,
  type TableAlign,
} from "./agent-markdown";
import { useT } from "@/i18n/i18n";

const linkClass =
  "text-link underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none";

const headingClass = {
  1: "text-base font-semibold tracking-tight",
  2: "text-[15px] font-semibold tracking-tight",
  3: "text-sm font-semibold",
} as const;

/** Nested list items step in by one marker width per level; top-level items keep the list's own markers. */
const DEPTH_CLASS = [
  undefined,
  "ml-5 list-[circle]",
  "ml-10 list-[square]",
  "ml-15 list-[square]",
] as const;

const alignClass = (align: TableAlign) =>
  align === "right"
    ? "text-right"
    : align === "center"
      ? "text-center"
      : "text-left";

export function AgentMessageBody({ content }: { content: string }) {
  const blocks = parseAgentMessage(content);
  if (!blocks.length) return null;
  return (
    <div className="min-w-0 max-w-full space-y-3 text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
      {blocks.map((block, index) => (
        <Block block={block} first={index === 0} key={index} />
      ))}
    </div>
  );
}

function Block({ block, first }: { block: AgentBlock; first: boolean }) {
  switch (block.type) {
    case "details":
      return <DetailsBlock text={block.text} />;
    case "heading": {
      const Tag = `h${block.level + 2}` as "h3" | "h4" | "h5";
      return (
        <Tag className={`${headingClass[block.level]} ${first ? "" : "pt-1"}`}>
          {renderInlines(block.inlines)}
        </Tag>
      );
    }
    case "list":
      return <ListBlock block={block} />;
    case "quote":
      return (
        <blockquote className="border-l-2 border-border pl-3 text-foreground/80">
          <Lines lines={block.lines} />
        </blockquote>
      );
    case "code":
      return (
        <pre className="max-w-full overflow-x-auto rounded-xl border border-border bg-panel-subtle px-3 py-2 font-mono text-xs leading-5 [overflow-wrap:normal]">
          <code>{block.text}</code>
        </pre>
      );
    case "table":
      return <TableBlock block={block} />;
    case "rule":
      return <hr className="border-border" />;
    case "paragraph":
      return (
        <p>
          <Lines lines={block.lines} />
        </p>
      );
  }
}

function Lines({ lines }: { lines: AgentInline[][] }) {
  return lines.map((line, index) => (
    <Fragment key={index}>
      {index > 0 ? <br /> : null}
      {renderInlines(line)}
    </Fragment>
  ));
}

function DetailsBlock({ text }: { text: string }) {
  const t = useT();
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line));
  if (!lines.length) return null;
  return (
    <details className="rounded-[15px] border border-border bg-panel-subtle px-3 py-2">
      <summary className="cursor-pointer text-xs font-medium text-muted">
        {t("agent.showDetails")}
      </summary>
      <div className="mt-2 space-y-1 break-words text-xs leading-5 text-foreground/80">
        {lines.map((line, index) => (
          <p key={index}>{renderInlines(parseInlines(line))}</p>
        ))}
      </div>
    </details>
  );
}

function ListBlock({ block }: { block: AgentBlock & { type: "list" } }) {
  const Tag = block.ordered ? "ol" : "ul";
  return (
    <Tag
      className={`space-y-1 pl-5 marker:text-muted ${block.ordered ? "list-decimal" : "list-disc"}`}
      start={block.ordered && block.start !== 1 ? block.start : undefined}
    >
      {block.items.map((item, index) => (
        <li
          className={DEPTH_CLASS[Math.min(item.depth, DEPTH_CLASS.length - 1)]}
          key={index}
        >
          {renderInlines(item.inlines)}
        </li>
      ))}
    </Tag>
  );
}

function TableBlock({ block }: { block: AgentBlock & { type: "table" } }) {
  return (
    <div className="max-w-full overflow-x-auto rounded-xl border border-border">
      <table className="w-full border-collapse text-xs leading-5 tabular-nums [overflow-wrap:normal]">
        <thead className="bg-panel-subtle">
          <tr>
            {block.header.map((cell, index) => (
              <th
                className={`whitespace-nowrap px-3 py-1.5 font-medium text-muted ${alignClass(block.align[index] ?? null)}`}
                key={index}
                scope="col"
              >
                {renderInlines(cell)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr className="border-t border-border" key={rowIndex}>
              {block.header.map((_, index) => (
                <td
                  className={`px-3 py-1.5 align-top ${alignClass(block.align[index] ?? null)}`}
                  key={index}
                >
                  {renderInlines(row[index] ?? [])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderInlines(inlines: AgentInline[]) {
  return inlines.map((inline, index) => {
    switch (inline.type) {
      case "link":
        return (
          <a
            className={linkClass}
            href={inline.href}
            key={index}
            rel="noopener noreferrer"
            target="_blank"
          >
            <bdi>{inline.label}</bdi>
            {inline.label !== new URL(inline.href).host && (
              <bdi dir="ltr" className="break-all"> ({new URL(inline.href).host})</bdi>
            )}
          </a>
        );
      case "strong":
        return (
          <strong className="font-semibold" key={index}>
            {inline.text}
          </strong>
        );
      case "em":
        return <em key={index}>{inline.text}</em>;
      case "strike":
        return (
          <s className="text-muted" key={index}>
            {inline.text}
          </s>
        );
      case "code":
        return (
          <code
            className="rounded-md bg-panel-subtle px-1 py-px font-mono text-[0.85em]"
            key={index}
          >
            {inline.text}
          </code>
        );
      case "text":
        return <Fragment key={index}>{inline.text}</Fragment>;
    }
  });
}
