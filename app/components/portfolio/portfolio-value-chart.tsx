"use client";

import type { ComponentProps } from "react";
import { ValueChart } from "@/components/charts/value-chart";
import { useT } from "@/i18n/i18n";

/** The portfolio's value history card. */
export function PortfolioValueChart(props: Omit<ComponentProps<typeof ValueChart>, "title" | "rangeSwitchId">) {
  const t = useT();
  return <ValueChart {...props} rangeSwitchId="portfolio-range" title={t("portfolio.valueHistory")} />;
}
