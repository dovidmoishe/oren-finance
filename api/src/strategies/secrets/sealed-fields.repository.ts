import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import { SEALED_PREFIX, type SecretField } from './envelope';

/** One stored private value: the row, its owner and the text as stored. */
export interface StoredField {
  id: string;
  ownerId: string;
  value: string;
  /** strategy_version.source only: the code hash the value must keep. */
  sha256: string | null;
}

interface FieldSql {
  /** Selects id, owner_id, value, sha256 for owned rows with a non-null value. */
  select: SQL;
  value: SQL;
  owner: SQL;
  /** Sets the value to `to` where it still equals `from`. */
  update: (id: string, from: string, to: string) => SQL;
}

const FIELDS: Record<SecretField, FieldSql> = {
  'strategy.thesis': {
    select: sql`select s.id, s.owner_id, s.thesis as value, null as sha256
      from strategies s where s.owner_id is not null and s.thesis is not null`,
    value: sql`s.thesis`,
    owner: sql`s.owner_id`,
    update: (id, from, to) =>
      sql`update strategies set thesis = ${to} where id = ${id} and thesis = ${from}`,
  },
  'strategy_version.source': {
    select: sql`select v.id, s.owner_id, v.source as value, v.sha256
      from strategy_versions v join strategies s on s.id = v.strategy_id
      where s.owner_id is not null`,
    value: sql`v.source`,
    owner: sql`s.owner_id`,
    update: (id, from, to) =>
      sql`update strategy_versions set source = ${to} where id = ${id} and source = ${from}`,
  },
  'strategy_version.authoring_thesis': {
    select: sql`select v.id, s.owner_id, v.authoring->>'thesis' as value, null as sha256
      from strategy_versions v join strategies s on s.id = v.strategy_id
      where s.owner_id is not null and v.authoring->>'thesis' is not null`,
    value: sql`(v.authoring->>'thesis')`,
    owner: sql`s.owner_id`,
    update: (id, from, to) =>
      sql`update strategy_versions set authoring = jsonb_set(authoring, '{thesis}', to_jsonb(${to}::text))
        where id = ${id} and authoring->>'thesis' = ${from}`,
  },
  'strategy_draft.thesis': {
    select: sql`select d.id, d.owner_id, d.thesis as value, null as sha256
      from strategy_drafts d where true`,
    value: sql`d.thesis`,
    owner: sql`d.owner_id`,
    update: (id, from, to) =>
      sql`update strategy_drafts set thesis = ${to} where id = ${id} and thesis = ${from}`,
  },
};

export const SECRET_FIELDS = Object.keys(FIELDS) as SecretField[];

const SEALED_LIKE = `${SEALED_PREFIX}%`;

/**
 * Raw access to the sealed strategy columns for the sealing jobs (legacy
 * backfill and re-sealing after a key rotation). Feature code reads these
 * columns through the strategy stores, which open them.
 */
@Injectable()
export class SealedFieldsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Owned values still stored as plaintext: everyone's, or one owner's. */
  async plaintext(
    field: SecretField,
    limit: number,
    ownerId?: string,
    afterId?: string,
  ): Promise<StoredField[]> {
    const f = FIELDS[field];
    const mine =
      ownerId === undefined ? sql`` : sql`and ${f.owner} = ${ownerId}`;
    const cursor = afterId === undefined ? sql`` : sql`where id > ${afterId}`;
    return this.rows(
      sql`select * from (${f.select} and ${f.value} not like ${SEALED_LIKE} ${mine}) as pending
          ${cursor} order by id limit ${limit}`,
    );
  }

  /** The owner's sealed values under any key version other than `version`. */
  async sealedOutside(
    field: SecretField,
    ownerId: string,
    version: number,
    limit: number,
  ): Promise<StoredField[]> {
    const f = FIELDS[field];
    return this.rows(
      sql`${f.select} and ${f.owner} = ${ownerId}
        and ${f.value} like ${SEALED_LIKE}
        and ${f.value} not like ${`${SEALED_PREFIX}${version}:%`}
        limit ${limit}`,
    );
  }

  /** Whether any of the owner's values is sealed with key `version`. */
  async usesVersion(ownerId: string, version: number): Promise<boolean> {
    for (const field of SECRET_FIELDS) {
      const f = FIELDS[field];
      const rows = await this.rows(
        sql`${f.select} and ${f.owner} = ${ownerId}
          and ${f.value} like ${`${SEALED_PREFIX}${version}:%`} limit 1`,
      );
      if (rows.length) return true;
    }
    return false;
  }

  /** Replaces a value only if it is unchanged since it was read. */
  async replace(
    field: SecretField,
    id: string,
    from: string,
    to: string,
  ): Promise<boolean> {
    const rows = await this.db.execute(
      sql`${FIELDS[field].update(id, from, to)} returning id`,
    );
    return rows.length > 0;
  }

  private async rows(query: SQL): Promise<StoredField[]> {
    const rows = await this.db.execute<{
      id: string;
      owner_id: string;
      value: string;
      sha256: string | null;
    }>(query);
    return rows.map((r) => ({
      id: r.id,
      ownerId: r.owner_id,
      value: r.value,
      sha256: r.sha256,
    }));
  }
}
