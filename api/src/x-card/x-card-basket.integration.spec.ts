import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from '../database/database.provider';
import { XCardBasketRepository } from './x-card-basket.repository';
import { XCardRepository } from './x-card.repository';

const url = process.env.MCP_TEST_POSTGRES_URL;
const databaseSuite = url ? describe : describe.skip;

databaseSuite('X card baskets in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let db: Database;
  let cards: XCardRepository;
  let baskets: XCardBasketRepository;

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !['localhost', '127.0.0.1'].includes(target.hostname) ||
      target.pathname !== '/oren_mcp_test'
    )
      throw new Error(
        'X card tests require the disposable local oren_mcp_test database',
      );
    client = postgres(url!, { max: 4 });
    db = drizzle(client) as unknown as Database;
    await migrate(db, { migrationsFolder: resolve('lib/db/migrations') });
    cards = new XCardRepository(db);
    baskets = new XCardBasketRepository(db);
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  it('stores the basket plan on a card and clears it when the card is replaced', async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const plan = {
      source: 'ai' as const,
      weights: [
        { assetId: 'sbux', weightPercent: 60, reason: 'coffee runs' },
        { assetId: 'nvda', weightPercent: 40 },
      ],
    };
    const card = {
      createdBy: 'did:privy:alice',
      xUserId,
      xUsername: `u${randomBytes(6).toString('hex')}`,
      xName: 'Alice',
      picks: [
        { assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks', posts: 3 },
        { assetId: 'nvda', ticker: 'NVDA', name: 'NVIDIA', posts: 2 },
      ],
      postsRead: 30,
    };
    const first = await cards.replace({
      ...card,
      id: randomBytes(9).toString('base64url'),
      basket: plan,
    });
    expect((await cards.findLive(first.id))?.basket).toEqual(plan);
    await cards.replace({ ...card, id: randomBytes(9).toString('base64url') });
    const [old] = await client<{ basket: unknown }[]>`
      SELECT basket FROM x_cards WHERE id = ${first.id}`;
    expect(old.basket).toBeNull();
  });

  it('accepts the x_card feature source on executions', async () => {
    const [row] = await client<{ feature_source: string }[]>`
      INSERT INTO executions (wallet_address, type, feature_source)
      VALUES ('wallet', 'stock_purchase', 'x_card') RETURNING feature_source`;
    expect(row.feature_source).toBe('x_card');
  });

  it('reports basket counts and dollars without account ids', async () => {
    const since = new Date(Date.now() - 1_000);
    const before = await baskets.report(since);
    const cardId = randomBytes(9).toString('base64url');
    await baskets.record({
      basketId: randomUUID(),
      cardId,
      privyUserId: 'did:privy:owner',
      ownCard: true,
      amountUsd: '25.5',
    });
    await baskets.record({
      basketId: randomUUID(),
      cardId,
      privyUserId: 'did:privy:visitor',
      ownCard: false,
      amountUsd: '10.01',
    });
    const after = await baskets.report(since);
    expect(after.created - before.created).toBe(2);
    expect(after.fromOwnCard - before.fromOwnCard).toBe(1);
    expect(after.fromOthersCards - before.fromOthersCards).toBe(1);
    expect(after.requestedUsd - before.requestedUsd).toBeCloseTo(35.51, 2);
    expect(JSON.stringify(after)).not.toContain('did:privy');
  });
});
