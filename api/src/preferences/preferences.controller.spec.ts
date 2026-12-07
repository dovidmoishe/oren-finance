import { BadRequestException } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { fakeSession } from '../auth/auth-session.testing';
import type { Database } from '../database/database.provider';
import { PreferencesController } from './preferences.controller';
import { PreferencesRepository } from './preferences.repository';
import { PreferencesService } from './preferences.service';
import { interestIds, type InterestId } from '../../types/sectors';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const draft: {
  sectors: InterestId[];
  morningBrief: boolean;
  breakingNews: boolean;
  briefTime: string;
  timeZone: string;
  tradeReceipts?: boolean;
} = {
  sectors: ['energy', 'informationTechnology'],
  morningBrief: true,
  breakingNews: false,
  briefTime: '08:00',
  timeZone: 'Africa/Lagos',
};

const sessions = {
  alice: fakeSession({
    userId: 'did:privy:alice',
    email: 'alice@example.test',
  }),
  bob: fakeSession({ userId: 'did:privy:bob' }),
  unverified: fakeSession({
    userId: 'did:privy:unverified',
    email: 'unverified@example.test',
    emailVerified: false,
  }),
};

function setup() {
  const rows = new Map<string, unknown[]>();
  const query = jest.fn((sql: string, params: unknown[]) => {
    const [userId, ...values] = params as [string, ...unknown[]];
    if (sql.startsWith('insert')) rows.set(userId, values.slice(0, 5));
    const row = rows.get(userId);
    return Promise.resolve({ rows: row ? [row] : [] });
  });
  const db = drizzle(query);
  const controller = new PreferencesController(
    new PreferencesService(
      new PreferencesRepository(db as unknown as Database),
    ),
  );
  return { controller, query };
}

describe('account preferences', () => {
  it('does not enable email features for an address without verified ownership', async () => {
    const { controller, query } = setup();
    expect((await controller.get(sessions.unverified)).emailEligible).toBe(
      false,
    );
    query.mockClear();
    await expect(
      controller.put(sessions.unverified, draft),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });
  it('stores one set per authenticated user and can revoke either opt-in independently', async () => {
    const { controller } = setup();
    const alice = sessions.alice;
    expect(await controller.get(alice)).toEqual({
      preferences: null,
      emailEligible: true,
      supportedInterests: interestIds,
    });
    expect(await controller.put(alice, draft)).toEqual({
      preferences: draft,
      emailEligible: true,
      supportedInterests: interestIds,
    });
    const update = {
      ...draft,
      morningBrief: false,
      breakingNews: true,
      briefTime: '17:45',
    };
    await controller.put(alice, update);
    expect(await controller.get(alice)).toEqual({
      preferences: update,
      emailEligible: true,
      supportedInterests: interestIds,
    });
    expect(await controller.get(sessions.bob)).toEqual({
      preferences: null,
      emailEligible: false,
      supportedInterests: interestIds,
    });
  });

  it('round-trips sector and theme selections without changing existing opt-ins', async () => {
    const { controller } = setup();
    const preferences = {
      ...draft,
      sectors: [
        'artificialIntelligence',
        'semiconductors',
        'energy',
      ] as InterestId[],
    };
    await controller.put(sessions.alice, preferences);
    expect(await controller.get(sessions.alice)).toEqual({
      preferences,
      emailEligible: true,
      supportedInterests: interestIds,
    });
  });

  it('rejects email opt-in without a verified email before reaching storage', async () => {
    const { controller, query } = setup();
    await expect(controller.put(sessions.bob, draft)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects trade receipts without a verified email before reaching storage', async () => {
    const { controller, query } = setup();
    await expect(
      controller.put(sessions.unverified, {
        ...draft,
        morningBrief: false,
        tradeReceipts: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('saves trade receipts with the account wallets from the session', async () => {
    const { controller, query } = setup();
    const session = fakeSession({
      userId: 'did:privy:carol',
      email: 'carol@example.test',
      wallets: ['WalletA', 'WalletB'],
    });
    await controller.put(session, { ...draft, tradeReceipts: true });
    const [sql, params] = query.mock.calls.find(([text]) =>
      text.startsWith('insert'),
    )!;
    expect(sql).toContain('"receipt_wallets"');
    expect(params).toContain('{"WalletA","WalletB"}');
    expect(params).toContain(true);
  });

  it.each([
    { sectors: ['crypto'] },
    { sectors: ['energy', 'energy'] },
    { sectors: ['artificialIntelligence', 'artificialIntelligence'] },
    { sectors: ['artificialIntelligence', 'madeUpTheme'] },
    { morningBrief: 'true' },
    { briefTime: '24:00' },
    { timeZone: '+01:00' },
    { timeZone: 'Africa/Invalid' },
    { userId: 'did:privy:bob', emailVerified: false },
    { email: 'other@example.test' },
  ])('rejects malformed or identity fields %p', async (change) => {
    const { controller, query } = setup();
    await expect(
      controller.put(sessions.alice, { ...draft, ...change } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });
});
