interface Curve {
  id: string;
  runs: { summary: { ledgerSha256: string } }[];
}

/** Four references always publish. Equivalent challengers share a single curve. */
export function publishedCurves<T extends Curve>(curves: T[]) {
  const survivors = curves.slice(4);
  const ledgers = new Set(
    survivors.map((c) => c.runs.map((r) => r.summary.ledgerSha256).join('/')),
  );
  if (ledgers.size > 1) throw new Error('No common ledger');
  return {
    implementations: survivors.map((c) => c.id),
    curves: curves
      .slice(0, 5)
      .map((c, i) => ({ ...c, id: i === 4 ? 'momentum' : c.id })),
  };
}
