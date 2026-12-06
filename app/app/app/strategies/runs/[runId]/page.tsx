import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StrategyRun } from "@/components/strategies/strategy-run";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { strategiesEnabled } from "@/lib/strategies";

export const metadata: Metadata = { title: "Paper run", robots: PRIVATE_ROBOTS };

export default async function StrategyRunPage({ params }: PageProps<"/app/strategies/runs/[runId]">) {
  if (!strategiesEnabled()) notFound();
  const { runId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(runId)) notFound();
  return <StrategyRun runId={runId} />;
}
