import { NotFoundException } from '@nestjs/common';
import { validateEnv } from '../../config/env.schema';
import { ArenaController } from './arena';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '../../database/schema';
import { isNyseTradingDay } from '../../paper/market-data';
import { advance } from './engine';
import { ArenaRepository } from './arena.repository';
const day = 86400000;
const now = Date.parse('2027-03-16T01:00:00Z');
const bars = Array.from({ length: 125 }, (_, i) => ({
  session: Date.UTC(2027, 2, 15) + (i - 120) * day,
  close: 100 + i,
})).filter((b) => isNyseTradingDay(b.session));
it('uses completed sessions only and charges the next close once, even with future bars available', () => {
  const first = advance(undefined, bars, now);
  expect(first).toEqual(advance(undefined, bars.slice(0, -4), now));
  if (!first) throw new Error('No decision');
  expect(first.accounts.every((a) => a.units === '0')).toBe(true);
  expect(first.accounts[0].target).toBe(100);
  expect(advance(first, bars, now)).toBeNull();
  const second = advance(first, bars, now + day);
  expect(second?.accounts[0]).toMatchObject({
    fee: '0',
    equity: '10000000000',
  });
  expect(second?.withFees[0]).toMatchObject({
    units: '45203665',
    fee: '9990010',
    equity: '9990009990',
  });
  expect(second?.accounts.find((a) => a.id === 'cash')?.equity).toBe(
    '10000000000',
  );
});
it('refuses incomplete data and never fills a late or missed decision retrospectively', () => {
  expect(advance(undefined, bars.slice(0, -5), now)).toBeNull();
  const late = advance(undefined, bars, now + 13 * 3600000);
  if (!late) throw new Error('Missing late signal');
  for (const gap of [1, 2])
    expect(advance(late, bars, now + day * gap)?.accounts[0].units).toBe('0');
});
it('exits on the next eligible session after a down signal and charges the sale', () => {
  const crash = bars.map((b) =>
    b.session >= Date.UTC(2027, 2, 16) ? { ...b, close: 100 } : b,
  );
  const initial = advance(undefined, crash, now);
  if (!initial) throw new Error('Missing initial signal');
  const down = advance(initial, crash, now + day);
  if (!down) throw new Error('Missing down signal');
  expect(down.accounts[0].target).toBe(0);
  expect(BigInt(down.accounts[0].units)).toBeGreaterThan(0n);
  const sale = advance(down, crash, now + 2 * day);
  const sold = sale?.accounts[0];
  expect(sold?.units).toBe('0');
  expect(sold?.fee).toBe('0');
  expect(BigInt(sale?.withFees[0].fee ?? '0')).toBeGreaterThan(0n);
});
const url = process.env.PAPER_TEST_DATABASE_URL;
if (url)
  it('serializes concurrent workers and keeps recorded results private until publication', async () => {
    const name = 'arena_' + randomUUID().replaceAll('-', '');
    const client = postgres(url, { connection: { search_path: name } });
    try {
      await client.unsafe('create schema ' + name);
      await client.unsafe(
        readFileSync('lib/db/migrations/0066_bench_arena.sql', 'utf8'),
      );
      const repo = new ArenaRepository(drizzle(client, { schema }));
      for (const t of [now, now + day, now])
        await Promise.all([
          repo.record(bars, () => t),
          repo.record(bars, () => t),
        ]);
      expect((await repo.latest())?.withFees[0].units).toBe('45203665');
      const config = {
        POSTGRES_URL: url,
        TOKENS_API_KEY: 'test',
        ALCHEMY_API_KEY: 'test',
        BENCH_ARENA_ENABLED: 'true',
      };
      const hidden = new ArenaController(validateEnv(config), repo);
      await expect(hidden.read()).rejects.toBeInstanceOf(NotFoundException);
      const published = new ArenaController(
        validateEnv({ ...config, BENCH_PUBLIC_ENABLED: 'true' }),
        repo,
      );
      const response = await published.read();
      expect(response.published).toBe(true);
      expect(response.accounts.map((account) => account.id)).toContain('cash');
      expect(
        await client`select session_ms from bench_arena_frames`,
      ).toHaveLength(2);
    } finally {
      await client.unsafe('drop schema if exists ' + name + ' cascade');
      await client.end();
    }
  });
