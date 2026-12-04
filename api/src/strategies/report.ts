import type {
  GateReport,
  RulesCard,
  WindowStats,
} from '../../types/strategies';
import type { Check, ParamSchema, Params } from './contract';

/** The rules card a user approves, built from the schema, the checks and the gate report, never from model text. */
export function rulesCard(input: {
  name: string;
  summary: string;
  schema: ParamSchema;
  params: Params;
  checks: Check[];
  report: GateReport;
  changesFromThesis?: string[];
}): RulesCard {
  const full = (input.report.periods ?? []).find((p) => p.label === 'Full');
  return {
    name: input.name,
    summary: input.summary,
    changesFromThesis: input.changesFromThesis ?? [],
    assets: input.report.assets ?? [],
    params: Object.entries(input.schema).map(([name, spec]) => ({
      name,
      label: spec.label,
      value: input.params[name],
      allowed:
        spec.type === 'enum'
          ? spec.options.join(', ')
          : spec.type === 'asset'
            ? "any of the run's assets"
            : `${spec.min} to ${spec.max}${spec.step ? ` in steps of ${spec.step}` : ''}`,
    })),
    checks: [...new Set(input.checks.map((c) => c.label))],
    behaviour: {
      worstDropPct: full?.strategy?.maxDrawdownPct ?? null,
      buyAndHoldWorstDropPct: full?.buyAndHold?.maxDrawdownPct ?? null,
      investedPct: full?.strategy?.investedPct ?? null,
      changesPerYear: full?.strategy?.changesPerYear ?? null,
      costPctPerYear: input.report.costPctPerYear ?? null,
    },
    warnings: input.report.warnings ?? [],
    gatesPassed: input.report.passed,
  };
}

const pct = (v: number | undefined) =>
  v === undefined ? '' : `${v >= 0 ? '' : '−'}${Math.abs(v).toFixed(1)}%`;
const stats = (s: WindowStats | null) =>
  s
    ? `${pct(s.cagrPct).padStart(7)}/yr  worst ${pct(s.maxDrawdownPct).padStart(6)}  in ${s.investedPct.toFixed(0).padStart(3)}%${s.changesPerYear !== undefined ? `  ${s.changesPerYear.toFixed(1)} moves/yr` : ''}`
    : 'no data';

/** Plain-text report for scripts and for feeding back to the model that wrote the strategy. */
export function formatReport(r: GateReport): string {
  const lines = [
    `${r.passed ? 'PASSED' : 'FAILED'} · ${r.hash.slice(0, 12) || 'no hash'} · ${r.assets.join(', ')} · ${r.window.from} to ${r.window.to} · draft ${r.variantsTried}`,
    ...r.gates.map(
      (g) => `  ${g.pass ? 'pass' : 'FAIL'}  ${g.id}: ${g.summary}`,
    ),
  ];
  if (r.maxCostPctPerYear !== undefined) {
    const costs = [...new Set(Object.values(r.roundTripBps ?? {}))];
    lines.push(
      '',
      `Trading costs: ${r.costPctPerYear === null || r.costPctPerYear === undefined ? 'n/a' : `${r.costPctPerYear.toFixed(2)}% of the money a year, turnover ${(r.turnoverPerYear ?? 0).toFixed(1)}x`} at the defaults; budget ${r.maxCostPctPerYear}% a year at every setting. Round trip assumed: ${
        costs.length === 1
          ? `${(costs[0] / 100).toFixed(2)}% for every asset`
          : Object.entries(r.roundTripBps ?? {})
              .map(([a, b]) => `${a} ${(b / 100).toFixed(2)}%`)
              .join(', ')
      }.`,
    );
  }
  if (r.sweep.length) {
    lines.push('', 'Param sweep:');
    for (const s of r.sweep)
      lines.push(
        `  ${s.label.padEnd(34)} ${s.error ? `ERROR ${s.error}` : `${s.fillsPerYear.toFixed(1).padStart(5)} fills/yr  cost ${(s.costPctPerYear ?? 0).toFixed(2).padStart(5)}%/yr  ${stats(s.stats)}`}`,
      );
  }
  if (r.periods.length) {
    lines.push('', 'Strategy vs buy-and-hold of the same assets:');
    for (const p of [...r.periods, ...r.stressYears])
      lines.push(
        `  ${p.label.padEnd(10)} strategy ${stats(p.strategy)}`,
        `  ${''.padEnd(10)} hold     ${stats(p.buyAndHold)}`,
      );
  }
  if (r.warnings.length)
    lines.push('', 'Warnings:', ...r.warnings.map((w) => `  - ${w}`));
  return lines.join('\n');
}

const num = (v: number) =>
  Math.abs(v) >= 100 ? v.toFixed(2) : Number(v.toPrecision(4)).toString();

/** "Hold QQQ 100%. Met: QQQ above its 200-day average (681.09 vs 678.39)." Built only from the recorded decision. */
export function explainDecision(d: {
  targets: Record<string, number>;
  checks: Check[];
}): string {
  const held = Object.entries(d.targets).filter(([, w]) => w > 0);
  const target = held.length
    ? `Hold ${held.map(([a, w]) => `${a} ${Math.round(w * 100)}%`).join(', ')}${held.reduce((s, [, w]) => s + w, 0) < 0.995 ? ', rest in cash' : ''}.`
    : 'Hold cash.';
  const line = (c: Check) =>
    c.label +
    (c.value !== null
      ? ` (${num(c.value)}${c.threshold !== null ? ` vs ${num(c.threshold)}` : ''})`
      : '');
  const met = d.checks.filter((c) => c.pass).map(line);
  const unmet = d.checks.filter((c) => !c.pass).map(line);
  return [
    target,
    met.length ? `Met: ${met.join('; ')}.` : '',
    unmet.length ? `Not met: ${unmet.join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
