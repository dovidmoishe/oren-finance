import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StrategyDetail } from "@/components/strategies/strategy-detail";
import { StrategyAccessGate } from "@/components/strategies/strategy-access-gate";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { decodeTestParams } from "@/lib/strategies";

export const metadata: Metadata = { title: "Playbook", robots: PRIVATE_ROBOTS };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function PlaybookPage({ params, searchParams }: PageProps<"/app/agents/playbooks/[versionId]">) {
  const { versionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) notFound();
  // Settings carried from a try on history's "Start on paper"; the server checks them again.
  const query = await searchParams;
  const assets = one(query.assets)?.split(",").filter((a) => /^[A-Za-z][A-Za-z0-9.]{0,9}$/.test(a)).slice(0, 20);
  return (
    <StrategyAccessGate>
      <StrategyDetail versionId={versionId} sourceTestId={one(query.sourceTestId)} initialPriceMode={one(query.priceMode) === "coingecko_token" ? "coingecko_token" : "stock"} initialParams={decodeTestParams(one(query.params))} initialAssets={assets?.length ? assets : null} />
    </StrategyAccessGate>
  );
}
