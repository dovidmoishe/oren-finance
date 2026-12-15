export type AgentInline =
  | { type: "text"; text: string }
  | { type: "strong"; text: string }
  | { type: "em"; text: string }
  | { type: "strike"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; label: string; href: string };

/**
 * Inline markdown the agent writes: `code`, [label](url), **bold**, *italic*,
 * ~~struck~~ and bare urls. Only http(s) links survive; anything else stays text.
 */
const INLINE = new RegExp(
  [
    /`([^`\n]+)`/.source,
    /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/.source,
    /\*\*(?!\s)([^*\n]+?)\*\*|__(?!\s)([^_\n]+?)__/.source,
    /~~(?!\s)([^~\n]+?)~~/.source,
    /\*(?![\s*])([^*\n]+?)(?<!\s)\*|(?<![\p{L}\p{N}_])_(?![\s_])([^_\n]+?)(?<!\s)_(?![\p{L}\p{N}_])/u
      .source,
    /(https?:\/\/[^\s<)]+)/.source,
  ].join("|"),
  "gu",
);

export function parseInlines(input: string): AgentInline[] {
  const inlines: AgentInline[] = [];
  let last = 0;
  for (const match of input.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last)
      inlines.push({ type: "text", text: input.slice(last, index) });
    inlines.push(...inlinesOf(match));
    last = index + match[0].length;
  }
  if (last < input.length)
    inlines.push({ type: "text", text: input.slice(last) });
  return inlines.filter(
    (inline) => inline.type !== "text" || inline.text.length > 0,
  );
}

function inlinesOf(match: RegExpMatchArray): AgentInline[] {
  const [whole, code, label, url, bold, bold2, strike, em, em2, bare] = match;
  if (code !== undefined) return [{ type: "code", text: code }];
  if (label !== undefined && url !== undefined) {
    const href = safeHref(url);
    return [
      href ? { type: "link", label, href } : { type: "text", text: whole },
    ];
  }
  if (bold !== undefined || bold2 !== undefined)
    return [{ type: "strong", text: bold ?? bold2 ?? "" }];
  if (strike !== undefined) return [{ type: "strike", text: strike }];
  if (em !== undefined || em2 !== undefined)
    return [{ type: "em", text: em ?? em2 ?? "" }];
  const trimmed = trimUrlPunctuation(bare ?? "");
  const href = safeHref(trimmed);
  if (!href) return [{ type: "text", text: whole }];
  // Punctuation after a bare url ends the sentence, not the link.
  const rest = whole.slice(trimmed.length);
  return [
    { type: "link", label: linkTextForUrl(href), href },
    ...(rest ? [{ type: "text" as const, text: rest }] : []),
  ];
}

export function inlineText(inlines: AgentInline[]): string {
  return inlines
    .map((inline) => (inline.type === "link" ? inline.label : inline.text))
    .join("");
}

export function linkTextForUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    if (host === "x.com" || host === "twitter.com") {
      const handle = parsed.pathname.split("/").filter(Boolean)[0];
      if (handle && handle !== "i" && handle !== "intent") return `@${handle}`;
    }
    return host;
  } catch {
    return url;
  }
}

function safeHref(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function trimUrlPunctuation(value: string): string {
  return value.replace(/[),.;:!?]+$/, "");
}
