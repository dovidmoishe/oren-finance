import { afterEach, describe, expect, it, vi } from "vitest";

const getSeoStockPage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/seo-data", () => ({ getSeoStockPage }));
vi.mock("@/lib/stock-og", () => ({ STOCK_OG_SIZE: { width: 1200, height: 630 }, renderStockCard: vi.fn() }));

const params = (assetId: string) => ({ params: Promise.resolve({ assetId }) });

describe("stock share image metadata", () => {
  afterEach(() => getSeoStockPage.mockReset());

  it("never 404s, so the release build can collect it for an id the API does not know", async () => {
    const { generateImageMetadata } = await import("@/app/app/stocks/[assetId]/opengraph-image");
    getSeoStockPage.mockResolvedValue({ stock: null });
    await expect(generateImageMetadata(params("[__metadata_id__]"))).resolves.toEqual([
      expect.objectContaining({ id: "card", alt: "Tokenized stock. Research on Oren" }),
    ]);
  });

  it("still 404s the image itself for an unknown stock", async () => {
    const { default: Image } = await import("@/app/app/stocks/[assetId]/opengraph-image");
    getSeoStockPage.mockResolvedValue({ stock: null });
    await expect(Image(params("nope"))).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});
