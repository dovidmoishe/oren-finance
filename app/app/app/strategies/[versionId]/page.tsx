import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StrategyDetail } from "@/components/strategies/strategy-detail";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { strategiesEnabled } from "@/lib/strategies";

export const metadata: Metadata = { title: "Strategy", robots: PRIVATE_ROBOTS };

export default async function StrategyPage({ params }: PageProps<"/app/strategies/[versionId]">) {
  if (!strategiesEnabled()) notFound();
  const { versionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) notFound();
  return <StrategyDetail versionId={versionId} />;
}
