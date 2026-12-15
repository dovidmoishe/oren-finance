"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { requestPaperBenchmark } from "@/services/paper-lab-service";

// Reviews run hourly and the report carries every journal, so a slow refresh is enough.
export const PAPER_BENCHMARK_REFRESH_MS = 5 * 60_000;

/** The paper traders report. A failed refresh keeps the last report on screen. */
export function usePaperBenchmarkQuery() {
  return useQuery({
    queryKey: queryKeys.paperLab.benchmark(),
    queryFn: ({ signal }) => requestPaperBenchmark(signal),
    refetchInterval: PAPER_BENCHMARK_REFRESH_MS,
  });
}
