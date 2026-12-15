import { describe, expect, it, vi } from "vitest";

const renderCardImage = vi.hoisted(() => vi.fn(async () => new Response("png")));
vi.mock("@/lib/x-card-art", () => ({ renderCardImage }));
vi.mock("@/lib/x-card-server", () => ({ fetchCard: async (id: string) => ({ id: id === "oldcardid123" ? "newcardid456" : id }) }));

const { GET } = await import("@/app/card/[id]/image/route");
const params = Promise.resolve({ id: "abcdefghijkl" });

describe("the card image route", () => {
  it("sends any other query string to the bare URL so it can't dodge the CDN", async () => {
    const response = await GET(new Request("https://oren.finance/card/abcdefghijkl/image?x=1"), { params });
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://oren.finance/card/abcdefghijkl/image");
    const download = await GET(new Request("https://oren.finance/card/abcdefghijkl/image?download=1&x=2"), { params });
    expect(download.headers.get("location")).toBe("https://oren.finance/card/abcdefghijkl/image?download=1");
    expect(renderCardImage).not.toHaveBeenCalled();
  });

  it("renders the link preview and the download", async () => {
    await GET(new Request("https://oren.finance/card/abcdefghijkl/image"), { params });
    await GET(new Request("https://oren.finance/card/abcdefghijkl/image?download=1"), { params });
    expect(renderCardImage.mock.calls.map((call) => (call as unknown[])[1])).toEqual(["landscape", "portrait"]);
  });

  it("sends an old link of a remade card to the current card's image", async () => {
    const response = await GET(new Request("https://oren.finance/card/oldcardid123/image?download=1"), { params: Promise.resolve({ id: "oldcardid123" }) });
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://oren.finance/card/newcardid456/image?download=1");
  });
});
