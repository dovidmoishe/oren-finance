import { type AgentInline, inlineText, parseInlines } from "./agent-inline";

export { type AgentInline, linkTextForUrl, parseInlines } from "./agent-inline";

export interface AgentListItem {
  /** 0 for a top-level item, 1 and up for nested ones. */
  depth: number;
  inlines: AgentInline[];
}

export type TableAlign = "left" | "center" | "right" | null;

export type AgentBlock =
  | { type: "paragraph"; lines: AgentInline[][] }
  | { type: "heading"; level: 1 | 2 | 3; inlines: AgentInline[] }
  | { type: "list"; ordered: boolean; start: number; items: AgentListItem[] }
  | { type: "quote"; lines: AgentInline[][] }
  | { type: "code"; language: string | null; text: string }
  | {
      type: "table";
      align: TableAlign[];
      header: AgentInline[][];
      rows: AgentInline[][][];
    }
  | { type: "rule" }
  | { type: "details"; text: string };

const DETAILS_FENCE = /:::details\b[ \t]*\n?([\s\S]*?)\n?:::/gi;
const MENU_PROMPT =
  /^(want me to|i can|options|which (one|of these)|next i can|let me know if you want|here are (a few|some) options)\b/i;

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const ITEM = /^(\s*)([-*+]|(\d{1,9})[.)])\s+(.*)$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
/** At most this many table columns; the rest of a row is dropped. */
const MAX_COLUMNS = 8;

/**
 * Markdown the agent writes, parsed into blocks the chat renders itself. Raw
 * HTML is never rendered, links must be http(s), and two habits of chat models
 * are trimmed: a closing "want me to…" menu and boilerplate disclaimers.
 */
export function parseAgentMessage(raw: string): AgentBlock[] {
  const source = raw.replace(/\r\n/g, "\n");
  const blocks: AgentBlock[] = [];
  let last = 0;
  for (const match of source.matchAll(DETAILS_FENCE)) {
    const index = match.index ?? 0;
    blocks.push(...parseProse(source.slice(last, index)));
    const body = cleanDetails(match[1] ?? "");
    if (body) blocks.push({ type: "details", text: body });
    last = index + match[0].length;
  }
  blocks.push(...parseProse(source.slice(last)));
  return dropTrailingMenu(blocks.filter((block) => !isEmpty(block)));
}

function parseProse(source: string): AgentBlock[] {
  const lines = source.split("\n");
  const blocks: AgentBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    const text = paragraph.join("\n").trim();
    if (text && !isDisclaimer(text))
      blocks.push({
        type: "paragraph",
        lines: paragraph
          .map((line) => line.trim())
          .filter(Boolean)
          .map(parseInlines),
      });
    paragraph = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      // An unclosed fence (a reply still streaming) runs to the end.
      while (i < lines.length && !lines[i].trim().startsWith(fence[1]))
        body.push(lines[i++]);
      i++;
      blocks.push({
        type: "code",
        language: fence[2] || null,
        text: body.join("\n"),
      });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      const level = Math.min(3, heading[1].length) as 1 | 2 | 3;
      blocks.push({
        type: "heading",
        level,
        inlines: parseInlines(heading[2]),
      });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ type: "rule" });
      i++;
      continue;
    }
    if (line.includes("|") && TABLE_DIVIDER.test(lines[i + 1] ?? "")) {
      flush();
      const align = cells(lines[i + 1]).map(alignOf);
      const header = cells(line).map(parseInlines);
      const rows: AgentInline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim())
        rows.push(cells(lines[i++]).map(parseInlines));
      blocks.push({ type: "table", align, header, rows });
      continue;
    }
    if (QUOTE.test(line)) {
      flush();
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]))
        quoted.push((QUOTE.exec(lines[i++]) ?? [])[1] ?? "");
      const text = quoted.join("\n").trim();
      if (text && !isDisclaimer(text))
        blocks.push({
          type: "quote",
          lines: quoted
            .filter((l) => l.trim())
            .map((l) => parseInlines(l.trim())),
        });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      flush();
      const [list, next] = parseList(lines, i);
      blocks.push(list);
      i = next;
      continue;
    }
    paragraph.push(line);
    i++;
  }
  flush();
  return blocks;
}

/**
 * One list from line `start`: items at any indent, and indented plain lines
 * folded into the item above them. A top-level item of the other kind starts a new list.
 */
function parseList(
  lines: string[],
  start: number,
): [AgentBlock & { type: "list" }, number] {
  const first = ITEM.exec(lines[start]);
  const baseIndent = first?.[1].length ?? 0;
  const ordered = first?.[3] !== undefined;
  const list: AgentBlock & { type: "list" } = {
    type: "list",
    ordered,
    start: ordered ? Number(first?.[3] ?? 1) : 1,
    items: [],
  };
  const texts: { depth: number; text: string }[] = [];
  const indents: number[] = [baseIndent];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // A blank line ends the list unless an item of it follows.
      const next = ITEM.exec(lines[i + 1] ?? "");
      if (next && sameList(next, baseIndent, ordered)) {
        i++;
        continue;
      }
      break;
    }
    const item = ITEM.exec(line);
    if (item) {
      const indent = item[1].length;
      if (indent <= baseIndent && !sameList(item, baseIndent, ordered)) break;
      while (indents.length > 1 && indent < indents[indents.length - 1])
        indents.pop();
      if (indent > indents[indents.length - 1]) indents.push(indent);
      texts.push({ depth: Math.min(3, indents.length - 1), text: item[4] });
      i++;
      continue;
    }
    if (
      FENCE.test(line) ||
      HEADING.test(line) ||
      QUOTE.test(line) ||
      RULE.test(line) ||
      !texts.length ||
      // Unlike CommonMark, an unindented line after a list starts a paragraph:
      // that is what a chat reply means by it.
      line.length - line.trimStart().length <= baseIndent
    )
      break;
    texts[texts.length - 1].text += ` ${line.trim()}`;
    i++;
  }
  list.items = texts.map((t) => ({
    depth: t.depth,
    inlines: parseInlines(t.text.trim()),
  }));
  return [list, i];
}

function sameList(item: RegExpExecArray, baseIndent: number, ordered: boolean) {
  return item[1].length > baseIndent || (item[3] !== undefined) === ordered;
}

function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    // GFM: an escaped pipe (\|) is part of the cell, as in a link label.
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, "|").trim())
    .slice(0, MAX_COLUMNS);
}

function alignOf(cell: string): TableAlign {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

function dropTrailingMenu(blocks: AgentBlock[]): AgentBlock[] {
  const last = blocks.at(-1);
  const previous = blocks.at(-2);
  if (
    last?.type === "list" &&
    previous?.type === "paragraph" &&
    last.items.length >= 2 &&
    isMenuPrompt(inlineText(previous.lines.flat()))
  ) {
    return blocks.slice(0, -2);
  }
  if (last?.type === "paragraph" && isInlineMenu(last.lines)) {
    return blocks.slice(0, -1);
  }
  return blocks;
}

function isInlineMenu(lines: AgentInline[][]): boolean {
  if (lines.length < 3) return false;
  if (!isMenuPrompt(inlineText(lines[0] ?? []))) return false;
  return lines
    .slice(1)
    .every((line) => /^\d+[.)]\s+/.test(inlineText(line).trim()));
}

function isMenuPrompt(text: string): boolean {
  const prompt = text.trim();
  return prompt.length > 0 && prompt.length <= 160 && MENU_PROMPT.test(prompt);
}

function isDisclaimer(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 240) return false;
  return (
    /not financial advice/i.test(trimmed) ||
    /opinions are not facts/i.test(trimmed)
  );
}

function cleanDetails(body: string): string | undefined {
  const cleaned = body
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\u2028|\u2029/g, "\n")
    .replace(/\(the tool's details, unchanged\)/gi, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .join("\n");
  return cleaned || undefined;
}

function isEmpty(block: AgentBlock): boolean {
  switch (block.type) {
    case "details":
      return !block.text.trim();
    case "list":
      return block.items.length === 0;
    case "paragraph":
    case "quote":
      return block.lines.every((line) => line.length === 0);
    case "heading":
      return block.inlines.length === 0;
    case "code":
      return !block.text.trim();
    case "table":
      return block.header.length === 0;
    case "rule":
      return false;
  }
}
