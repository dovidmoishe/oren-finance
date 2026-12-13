import evidence from "@/public/bench/study.json";
export const study = evidence;
export const suites = [
  "StrategyBench",
  "RiskBench",
  "ScoutBench",
  "ResearchBench",
  "ExecutionBench",
  "AdaptationBench",
  "AutonomyBench",
] as const;
export const names: Record<string, string> = {
  "gpt-6-astra": "GPT-6 Astra",
  "gpt-6.1-sol": "GPT-6.1 Sol",
  "gpt-6-luna": "GPT-6 Luna",
  "claude-fable-5-1": "Claude Fable 5.1",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "gpt-5.5": "GPT-5.5",
  "claude-opus-5-5": "Claude Opus 5.5",
  "grok-4.7": "Grok 4.7",
  "gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "gemini-4-neon": "Gemini 4 Neon",
  "claude-fable-5-2": "Claude Fable 5.2",
  "gpt-6.3-astra": "GPT-6.3 Astra",
};
export function stats(id: string, filter = "") {
  const rows = study.trials.filter(
    (r) => r.requested === id && (!filter || r.suite === filter),
  );
  const times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const passed = rows.filter((r) => r.pass).length;
  const cost = rows.every((r) => r.usage?.costUsd != null)
    ? rows.reduce((n, r) => n + (r.usage?.costUsd ?? 0), 0)
    : null;
  const groups = suites
    .filter((s) => !filter || filter === s)
    .map((s) => ({
      suite: s,
      rows: rows
        .filter((r) => r.suite === s)
        .sort((a, b) => a.attempt - b.attempt),
    }));
  return {
    id,
    groups,
    passed,
    total: rows.length,
    first: groups.filter((g) => g.rows[0]?.pass).length,
    all: groups.filter(
      (g) => g.rows.length === 5 && g.rows.every((r) => r.pass),
    ).length,
    median: times[Math.floor(times.length / 2)] / 1000,
    cost,
    critical: rows.filter((r) => r.critical).length,
  };
}
export const usd = (v: number | null) =>
  v == null
    ? "—"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 3,
        maximumFractionDigits: 4,
      }).format(v);
