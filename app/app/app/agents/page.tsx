import type { Metadata } from "next";
import { StrategiesHome } from "@/components/strategies/strategies-home";
import { StrategyAccessGate } from "@/components/strategies/strategy-access-gate";
import { PRIVATE_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = { title: "Agents", robots: PRIVATE_ROBOTS };

export default function AgentsPage() {
  return (
    <StrategyAccessGate>
      <StrategiesHome />
    </StrategyAccessGate>
  );
}
