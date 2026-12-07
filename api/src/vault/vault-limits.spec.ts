import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { PrepareLockDto } from './vault.controller';
import {
  MAX_LOCK_MS,
  MAX_LOCK_SECONDS,
  UNLOCK_TOO_FAR_MESSAGE,
} from './vault-limits';
import { VaultService } from './vault.service';

const DAY_MS = 86_400_000;
const pipe = new ValidationPipe({ transform: true });
const body = (unlockAt: Date) => ({
  action: 'lock',
  wallet: '11111111111111111111111111111111',
  asset: 'NVDA',
  amount: 1,
  unlockAt: unlockAt.toISOString(),
});
const validate = (value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: PrepareLockDto });

describe('vault lock duration bound', () => {
  it('matches the program constant with a one-day margin', () => {
    expect(MAX_LOCK_SECONDS).toBe(10 * 366 * 24 * 60 * 60);
    expect(MAX_LOCK_MS).toBe(MAX_LOCK_SECONDS * 1000 - DAY_MS);
  });

  it('accepts an unlock time nine years out', async () => {
    const unlockAt = new Date(Date.now() + 9 * 365 * DAY_MS);
    await expect(validate(body(unlockAt))).resolves.toMatchObject({
      unlockAt,
    });
  });

  it('rejects an unlock time past ten years with a clear error', async () => {
    const tooFar = new Date(Date.now() + MAX_LOCK_SECONDS * 1000);
    await expect(validate(body(tooFar))).rejects.toMatchObject({
      response: { message: [UNLOCK_TOO_FAR_MESSAGE] },
    });
  });

  it('rejects a millisecond unit bug', async () => {
    // Seconds read as milliseconds: tens of thousands of years out.
    const unitBug = new Date(Math.min(Date.now() * 1000, 8.64e15));
    await expect(validate(body(unitBug))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('is enforced by the service for callers that skip the DTO', async () => {
    const service = new VaultService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { VAULT_PROGRAM_LIVE: true } as never,
    );
    await expect(
      service.prepareLock({
        action: 'lock',
        wallet: '11111111111111111111111111111111',
        asset: 'NVDA',
        amount: 1,
        unlockAt: new Date(Date.now() + 11 * 366 * DAY_MS),
      }),
    ).rejects.toThrow(UNLOCK_TOO_FAR_MESSAGE);
  });
});
