import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StrategiesHome } from "@/components/strategies/strategies-home";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { strategiesEnabled } from "@/lib/strategies";

export const metadata: Metadata = { title: "Strategies", robots: PRIVATE_ROBOTS };

export default function StrategiesPage() {
  if (!strategiesEnabled()) notFound();
  return <StrategiesHome />;
}
