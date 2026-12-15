import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchWrapped = vi.fn();
const fetchOwnerWrapped = vi.fn();
const renderWrappedScene = vi.fn();

vi.mock("@/lib/wrapped-server", () => ({ fetchWrapped, fetchOwnerWrapped }));
vi.mock("@/lib/wrapped-art", () => ({ renderWrappedScene }));
vi.mock("@/lib/wrapped-limit", () => ({ allowRender: () => true, visitorOf: () => "visitor" }));

const { GET } = await import("@/app/wrapped/[id]/scene/[key]/route");

const stocks = { id: "abcdefghijkl", stats: { kind: "stocks", year: 2026 }, amounts: undefined };
const crypto = { id: "abcdefghijkl", stats: { kind: "crypto", year: 2026 } };

function scene(kind?: string, authorization?: string) {
  const url = new URL(`http://oren.test/wrapped/abcdefghijkl/scene/card${kind ? `?kind=${kind}` : ""}`);
  return GET(new Request(url, authorization ? { headers: { authorization } } : undefined), {
    params: Promise.resolve({ id: "abcdefghijkl", key: "card" }),
  });
}

describe("public lookup scene kind", () => {
  beforeEach(() => {
    fetchWrapped.mockReset();
    fetchOwnerWrapped.mockReset();
    renderWrappedScene.mockReset();
    renderWrappedScene.mockResolvedValue(new Response("png"));
  });

  it("renders a lookup card's other kind without asking for an owner", async () => {
    fetchWrapped.mockResolvedValue(crypto);
    const response = await scene("crypto");
    expect(response.status).toBe(200);
    expect(fetchWrapped).toHaveBeenCalledWith("abcdefghijkl", { kind: "crypto" });
    expect(fetchOwnerWrapped).not.toHaveBeenCalled();
    expect(renderWrappedScene).toHaveBeenCalledWith(crypto, "card", { private: false });
  });

  it("does not serve an owner card's other kind without that owner", async () => {
    fetchWrapped.mockResolvedValue(null);
    const response = await scene("crypto");
    expect(response.status).toBe(404);
    expect(fetchOwnerWrapped).not.toHaveBeenCalled();
    expect(renderWrappedScene).not.toHaveBeenCalled();
  });

  it("still requires the signed-in owner for an owner card's other kind", async () => {
    fetchWrapped.mockImplementation((_id: string, options?: { kind?: string }) => Promise.resolve(options?.kind ? null : stocks));
    fetchOwnerWrapped.mockResolvedValue({ stats: crypto.stats, amounts: { volumeUsd: 10 } });
    const response = await scene("crypto", "Bearer token");
    expect(response.status).toBe(200);
    expect(fetchOwnerWrapped).toHaveBeenCalledWith("abcdefghijkl", "Bearer token", "crypto");
    expect(renderWrappedScene).toHaveBeenCalledWith(expect.objectContaining({ stats: crypto.stats }), "card", { private: true });
  });
});
