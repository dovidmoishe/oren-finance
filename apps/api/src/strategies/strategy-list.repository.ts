import { desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.provider';
import { strategies, strategyVersions } from '../database/schema';
import { BUILTINS } from './builtin';
import type { VersionRow } from './strategy-versions.store';
import type { StrategyVersionSecrets } from './strategy-version-secrets';

export async function listLatestStrategies(
  db: Database,
  fields: StrategyVersionSecrets,
  ownerId: string,
) {
  const rows = await db
    .select({ strategy: strategies, version: strategyVersions })
    .from(strategies)
    .innerJoin(strategyVersions, eq(strategyVersions.strategyId, strategies.id))
    .where(
      sql`(${strategies.ownerId} = ${ownerId} or ${strategies.authorKind} = 'oren')`,
    )
    .orderBy(desc(strategies.createdAt), desc(strategyVersions.version));
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows)
    if (!latest.has(r.strategy.id)) latest.set(r.strategy.id, r);
  const listed = [...latest.values()];
  return Promise.all(
    listed.map(async ({ strategy, version }) =>
      strategyListItem(strategy, version, await fields.thesis(strategy)),
    ),
  );
}

function strategyListItem(
  strategy: typeof strategies.$inferSelect,
  version: VersionRow,
  thesis: string | null,
) {
  return {
    id: strategy.id,
    slug: strategy.slug,
    name: strategy.name,
    summary: strategy.summary,
    authorKind: strategy.authorKind,
    thesis,
    versionId: version.id,
    version: version.version,
    status: version.status,
    model: version.authoring?.model ?? null,
    changes: version.authoring?.changes ?? [],
    costPctPerYear: version.gateReport?.costPctPerYear ?? null,
    defaultAssets: strategy.slug
      ? (BUILTINS[strategy.slug]?.assets ?? version.gateReport?.assets ?? [])
      : (version.gateReport?.assets ?? []),
    createdAt: version.createdAt,
  };
}
