import { describe, expect, it } from "vitest";
import {
  linkTextForUrl,
  parseAgentMessage,
} from "@/components/agent/agent-markdown";

describe("parseAgentMessage", () => {
  it("renders short names as links and parks numbers behind details", () => {
    const blocks = parseAgentMessage(
      [
        "Mostly bullish: 30 of 39 writers are positive on Tesla.",
        "",
        "- [BowTied Bull](https://x.com/BowTiedBull/status/1) is adding.",
        "- [@TheLongInvest](https://x.com/TheLongInvest/status/2) is cautious.",
        "",
        ":::details",
        "RSI14: 60.27",
        ":::",
        "",
        "Not financial advice. Opinions are not facts.",
        "",
        "Want me to:",
        "1. Summarize the quotes",
        "2. Compare the writers",
        "3. Draft a limit order",
      ].join("\n"),
    );

    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toMatchObject({
      type: "paragraph",
      lines: [
        [{ text: "Mostly bullish: 30 of 39 writers are positive on Tesla." }],
      ],
    });
    const list = blocks[1];
    expect(list.type).toBe("list");
    if (list.type !== "list") return;
    expect(list.items[0].inlines[0]).toMatchObject({
      type: "link",
      label: "BowTied Bull",
      href: "https://x.com/BowTiedBull/status/1",
    });
    expect(list.items[1].inlines[0]).toMatchObject({ label: "@TheLongInvest" });
    expect(blocks[2]).toMatchObject({
      type: "details",
      text: expect.stringMatching(/RSI14/),
    });
    expect(JSON.stringify(blocks)).not.toMatch(/not financial advice/i);
    expect(JSON.stringify(blocks)).not.toMatch(/Summarize the quotes/);
  });

  it.each([
    "Hello\n\n:::details\n:::\n",
    "Hello\n\n:::details\n\n:::\n",
    "Hello\n\n:::details\n​\n:::\n",
    "Hello\n\n:::details\n(the tool's details, unchanged)\n:::\n",
  ])("does not render an empty details toggle for %j", (sample) => {
    const blocks = parseAgentMessage(sample);
    expect(blocks.some((block) => block.type === "details")).toBe(false);
    expect(blocks[0]).toMatchObject({ lines: [[{ text: "Hello" }]] });
  });

  it("keeps real details and trims their padding", () => {
    const shown = parseAgentMessage(
      "Hello\n\n:::details\nPositive 31, negative 9.\n:::",
    );
    expect(shown.at(-1)).toMatchObject({
      type: "details",
      text: expect.stringMatching(/negative 9/),
    });

    const padded = parseAgentMessage(
      [
        "Hello",
        "",
        ":::details",
        "",
        "",
        "Sources: X post 28.",
        "",
        "",
        ":::",
      ].join("\n"),
    );
    expect(padded.at(-1)).toEqual(
      expect.objectContaining({ type: "details", text: "Sources: X post 28." }),
    );
  });

  it("linkifies a raw X url as the handle and ignores unsafe schemes", () => {
    expect(linkTextForUrl("https://x.com/TheLongInvest/status/2")).toBe(
      "@TheLongInvest",
    );
    const [first] = parseAgentMessage(
      "See https://x.com/BowTiedBull/status/9 and [bad](javascript:alert(1)).",
    );
    expect(first).toMatchObject({ type: "paragraph" });
    if (first.type !== "paragraph") return;
    expect(first.lines[0][1]).toMatchObject({
      type: "link",
      label: "@BowTiedBull",
    });
    expect(first.lines[0].at(-1)).toMatchObject({ type: "text" });
  });

  it("renders headings and a list that follows a paragraph line", () => {
    const blocks = parseAgentMessage(
      [
        "### 5. Rotation strategy",
        "Rotate between the strongest names each week:",
        "- Rank by **63-day** change",
        "- Hold the *top two*",
        "  - skip any below its 200-day average",
        "Then check again next week.",
      ].join("\n"),
    );
    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "list",
      "paragraph",
    ]);
    expect(blocks[0]).toMatchObject({
      level: 3,
      inlines: [{ type: "text", text: "5. Rotation strategy" }],
    });
    const list = blocks[2];
    if (list.type !== "list") throw new Error("expected a list");
    expect(list.items.map((i) => i.depth)).toEqual([0, 0, 1]);
    expect(list.items[0].inlines).toContainEqual({
      type: "strong",
      text: "63-day",
    });
    expect(list.items[1].inlines).toContainEqual({
      type: "em",
      text: "top two",
    });
  });

  it("keeps numbered sections as one ordered list with its start", () => {
    const [list] = parseAgentMessage("3. Third\n4. Fourth\n\n5. Fifth");
    expect(list).toMatchObject({ type: "list", ordered: true, start: 3 });
    if (list.type === "list") expect(list.items).toHaveLength(3);
  });

  it("parses tables, code, quotes and rules", () => {
    const blocks = parseAgentMessage(
      [
        "| Stock | Weight |",
        "|:--|--:|",
        "| NVDA | 40% |",
        "| `AAPL` | 20% |",
        "",
        "```js",
        "const x = 1 * 2 * 3;",
        "```",
        "",
        "> Weekly checks lag fast rebounds.",
        "",
        "---",
      ].join("\n"),
    );
    expect(blocks.map((b) => b.type)).toEqual([
      "table",
      "code",
      "quote",
      "rule",
    ]);
    expect(blocks[0]).toMatchObject({
      align: ["left", "right"],
      rows: [
        [[{ text: "NVDA" }], [{ text: "40%" }]],
        [[{ type: "code", text: "AAPL" }], [{ text: "20%" }]],
      ],
    });
    expect(blocks[1]).toEqual({
      type: "code",
      language: "js",
      text: "const x = 1 * 2 * 3;",
    });
  });

  it("keeps an escaped pipe inside its table cell", () => {
    const [table] = parseAgentMessage(
      [
        "| Item | Source |",
        "| --- | --- |",
        "| NVDA | [AI Computing \\| NVIDIA](https://nvidia.com) |",
      ].join("\n"),
    );
    expect(table).toMatchObject({
      type: "table",
      rows: [
        [
          [{ text: "NVDA" }],
          [
            {
              type: "link",
              label: "AI Computing | NVIDIA",
              href: "https://nvidia.com/",
            },
          ],
        ],
      ],
    });
  });

  it("treats an unclosed code fence as code while a reply streams", () => {
    expect(parseAgentMessage("Here:\n```\nline one")).toEqual([
      { type: "paragraph", lines: [[{ type: "text", text: "Here:" }]] },
      { type: "code", language: null, text: "line one" },
    ]);
  });

  it("leaves arithmetic and snake_case alone and ends bare links before punctuation", () => {
    const [p] = parseAgentMessage(
      "2 * 3 * 4 for top_n_names, see https://oren.finance.",
    );
    if (p.type !== "paragraph") throw new Error("expected a paragraph");
    expect(p.lines[0].some((i) => i.type === "em")).toBe(false);
    expect(p.lines[0].slice(-2)).toEqual([
      { type: "link", label: "oren.finance", href: "https://oren.finance/" },
      { type: "text", text: "." },
    ]);
  });
});
