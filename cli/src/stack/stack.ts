import { basename } from 'node:path';
import type { Oren } from '../oren.ts';
import { COMPANIES } from './companies.ts';
import { scanRepo, type Signal } from './scan.ts';

export interface StackCompany {
  name: string;
  ticker?: string;
  /** The tools behind the match, most used first. */
  evidence: string[];
  /** How many places in the repo point at it. */
  weight: number;
  assetId?: string;
  price?: number;
  priceChange24h?: number;
}

export interface Stack {
  repo: string;
  tools: number;
  /** Public companies Oren can trade, heaviest first. */
  stocks: StackCompany[];
  /** Private companies, and public ones Oren can't trade yet. */
  others: StackCompany[];
}

/** Which companies a set of signals points at. Pure, so it's easy to test. */
export function matchCompanies(signals: Signal[]): StackCompany[] {
  const found: StackCompany[] = [];
  for (const company of COMPANIES) {
    const counts = new Map<string, number>();
    for (const signal of signals) {
      if (company.matches(signal)) counts.set(signal.name, (counts.get(signal.name) ?? 0) + 1);
    }
    if (!counts.size) continue;
    const evidence = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
    found.push({ name: company.name, ticker: company.ticker, evidence, weight: [...counts.values()].reduce((a, b) => a + b, 0) });
  }
  return found.sort((a, b) => b.evidence.length - a.evidence.length || b.weight - a.weight);
}

/** Scans a repo, then keeps the stocks Oren can trade, with today's price. */
export async function readStack(root: string, oren: Pick<Oren, 'search'>): Promise<Stack> {
  const signals = scanRepo(root);
  const matched = matchCompanies(signals);
  const resolved = await Promise.all(
    matched.map(async (company) => {
      if (!company.ticker) return company;
      const hits = await oren.search(company.ticker).catch(() => []);
      const hit = hits.find((h) => h.ticker.toUpperCase() === company.ticker);
      return hit ? { ...company, assetId: hit.id, price: hit.price, priceChange24h: hit.priceChange24h } : company;
    }),
  );
  return {
    repo: basename(root),
    tools: new Set(signals.map((s) => `${s.kind}:${s.name}`)).size,
    stocks: resolved.filter((c) => c.assetId),
    others: resolved.filter((c) => !c.assetId),
  };
}
