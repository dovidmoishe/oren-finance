import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StrategyTest } from "@/components/strategies/strategy-test";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { strategiesEnabled } from "@/lib/strategies";

export const metadata: Metadata = { title: "Strategy test", robots: PRIVATE_ROBOTS };

export default async function StrategyTestPage({ params }: PageProps<"/app/strategies/tests/[testId]">) {
  if (!strategiesEnabled()) notFound();
  const { testId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(testId)) notFound();
  return <StrategyTest testId={testId} />;
}
