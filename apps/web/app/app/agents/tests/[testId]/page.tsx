import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StrategyTest } from "@/components/strategies/strategy-test";
import { StrategyAccessGate } from "@/components/strategies/strategy-access-gate";
import { PRIVATE_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = { title: "How it would have done", robots: PRIVATE_ROBOTS };

export default async function AgentTestPage({ params }: PageProps<"/app/agents/tests/[testId]">) {
  const { testId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(testId)) notFound();
  return (
    <StrategyAccessGate>
      <StrategyTest testId={testId} />
    </StrategyAccessGate>
  );
}
