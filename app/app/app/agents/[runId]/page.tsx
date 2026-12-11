import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AgentPage as AgentView } from "@/components/agents/agent-page";
import { StrategyAccessGate } from "@/components/strategies/strategy-access-gate";
import { PRIVATE_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = { title: "Agent", robots: PRIVATE_ROBOTS };

export default async function AgentPage({ params }: PageProps<"/app/agents/[runId]">) {
  const { runId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(runId)) notFound();
  return (
    <StrategyAccessGate>
      <AgentView runId={runId} />
    </StrategyAccessGate>
  );
}
