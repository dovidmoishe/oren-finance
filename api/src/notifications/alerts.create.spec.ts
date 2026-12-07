import { PriceAlerts } from './alerts';
import type { NotificationJobs } from './jobs';
import type { TokensService } from '../tokens/tokens.service';
import { NotificationConfig, type NotificationEnv } from './settings';

const mint = 'So11111111111111111111111111111111111111112';
const env = {
  NOTIFICATION_APP_ORIGIN: 'https://oren.test',
  NOTIFICATION_UNSUBSCRIBE_SECRET: 'x'.repeat(32),
  NOTIFICATION_ALERT_MINTS: mint,
  NOTIFICATION_TOKENS_PER_MINUTE: '10',
  NOTIFICATION_EMAIL_PER_MINUTE: '10',
  NOTIFICATION_PILOT_USERS: 'u1',
  PRICE_ALERTS_ENABLED: 'true',
  TOKENS_ALERT_TIMESTAMPS_VERIFIED: 'true',
};
let current: NotificationEnv = { ...env };

function service(price: number) {
  const now = Date.now();
  const transaction = jest.fn().mockRejectedValue(new Error('reached db'));
  const alerts = new PriceAlerts(
    { transaction } as never,
    {
      budget: jest.fn().mockResolvedValue(true),
    } as unknown as NotificationJobs,
    {
      getMarketSnapshots: jest.fn().mockResolvedValue([
        {
          mint,
          price,
          providerFetchedAt: now - 1000,
          lastTradeAt: now - 2000,
        },
      ]),
    } as unknown as TokensService,
    new NotificationConfig(current),
  );
  return { alerts, transaction };
}

describe('PriceAlerts.create target already met', () => {
  beforeEach(() => {
    current = { ...env };
  });
  const body = (direction: 'above' | 'below', target: string) => ({
    assetId: 'nvda',
    mint,
    direction,
    target,
  });

  it.each<['above' | 'below', string, number]>([
    ['above', '100', 105],
    ['above', '100', 100],
    ['below', '100', 95],
  ])('rejects %s %s when price is %d', async (d, t, price) => {
    const { alerts, transaction } = service(price);
    await expect(alerts.create('u1', true, body(d, t))).rejects.toMatchObject({
      status: 400,
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each<['above' | 'below', string, number]>([
    ['above', '100', 95],
    ['below', '100', 105],
  ])('accepts %s %s when price is %d', async (d, t, price) => {
    const { alerts, transaction } = service(price);
    await expect(alerts.create('u1', true, body(d, t))).rejects.toThrow(
      'reached db',
    );
    expect(transaction).toHaveBeenCalled();
  });

  it('keeps alerts on the pilot list until they are public', async () => {
    const { alerts, transaction } = service(90);
    await expect(
      alerts.create('other', true, body('above', '100')),
    ).rejects.toMatchObject({ status: 503 });
    expect(transaction).not.toHaveBeenCalled();

    current.PRICE_ALERTS_PUBLIC = 'true';
    delete current.NOTIFICATION_PILOT_USERS;
    await expect(
      alerts.create('other', true, body('above', '100')),
    ).rejects.toThrow('reached db');
    expect(transaction).toHaveBeenCalled();
  });

  it('still requires a verified email when alerts are public', async () => {
    current.PRICE_ALERTS_PUBLIC = 'true';
    delete current.NOTIFICATION_PILOT_USERS;
    const { alerts, transaction } = service(90);
    await expect(
      alerts.create('other', false, body('above', '100')),
    ).rejects.toMatchObject({ status: 400 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('reports the feature off for users outside the pilot until it is public', async () => {
    const execute = jest.fn().mockResolvedValue([]);
    const alerts = new PriceAlerts(
      { execute } as never,
      {} as never,
      {} as never,
      new NotificationConfig(current),
    );
    await expect(alerts.list('other', true)).resolves.toMatchObject({
      enabled: false,
      alerts: [],
    });
    current.PRICE_ALERTS_PUBLIC = 'true';
    await expect(alerts.list('other', true)).resolves.toMatchObject({
      enabled: true,
    });
    await expect(alerts.list('other', false)).resolves.toMatchObject({
      enabled: false,
    });
  });
});
