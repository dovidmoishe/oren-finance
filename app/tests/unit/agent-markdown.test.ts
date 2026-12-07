import { describe, expect, it } from "vitest";
import { linkTextForUrl, parseAgentMessage } from "@/components/agent/agent-markdown";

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
    expect(blocks[0]).toMatchObject({ type: "paragraph", lines: [[{ text: "Mostly bullish: 30 of 39 writers are positive on Tesla." }]] });
    const list = blocks[1];
    expect(list.type).toBe("list");
    if (list.type !== "list") return;
    expect(list.items[0][0]).toMatchObject({ type: "link", label: "BowTied Bull", href: "https://x.com/BowTiedBull/status/1" });
    expect(list.items[1][0]).toMatchObject({ label: "@TheLongInvest" });
    expect(blocks[2]).toMatchObject({ type: "details", text: expect.stringMatching(/RSI14/) });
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
    const shown = parseAgentMessage("Hello\n\n:::details\nPositive 31, negative 9.\n:::");
    expect(shown.at(-1)).toMatchObject({ type: "details", text: expect.stringMatching(/negative 9/) });

    const padded = parseAgentMessage(["Hello", "", ":::details", "", "", "Sources: X post 28.", "", "", ":::"].join("\n"));
    expect(padded.at(-1)).toEqual(expect.objectContaining({ type: "details", text: "Sources: X post 28." }));
  });

  it("linkifies a raw X url as the handle and ignores unsafe schemes", () => {
    expect(linkTextForUrl("https://x.com/TheLongInvest/status/2")).toBe("@TheLongInvest");
    const [first] = parseAgentMessage("See https://x.com/BowTiedBull/status/9 and [bad](javascript:alert(1)).");
    expect(first).toMatchObject({ type: "paragraph" });
    if (first.type !== "paragraph") return;
    expect(first.lines[0][1]).toMatchObject({ type: "link", label: "@BowTiedBull" });
    expect(first.lines[0].at(-1)).toMatchObject({ type: "text" });
  });
});
