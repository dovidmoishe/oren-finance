import type { PaperBenchmarkReport } from "@/types/paper-lab";
import { apiRequest } from "./api-client";

/** The PR 142 preview's paper trading benchmark. A 404 means this deployment isn't running it. */
export function requestPaperBenchmark(signal?: AbortSignal) {
  return apiRequest<PaperBenchmarkReport>("paper/benchmark", { cache: "no-store", signal });
}
