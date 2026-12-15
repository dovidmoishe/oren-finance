import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { privateAccounts } from '../database/schema';

export type PrivateAccount = {
  userId: string;
  wallet: string;
  accountIndex: number;
  privateAddress: string;
};

const columns = {
  userId: privateAccounts.userId,
  wallet: privateAccounts.wallet,
  accountIndex: privateAccounts.accountIndex,
  privateAddress: privateAccounts.privateAddress,
};

@Injectable()
export class PrivateAccountRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async find(
    userId: string,
    wallet: string,
    accountIndex: number,
  ): Promise<PrivateAccount | undefined> {
    const [row] = await this.db
      .select(columns)
      .from(privateAccounts)
      .where(
        and(
          eq(privateAccounts.userId, userId),
          eq(privateAccounts.wallet, wallet),
          eq(privateAccounts.accountIndex, accountIndex),
        ),
      )
      .limit(1);
    return row;
  }

  /**
   * Stores the link once. Returns the stored row, which differs from `input`
   * when this user and wallet already linked another private address, or
   * undefined when the private address belongs to someone else.
   */
  async linkOnce(input: PrivateAccount): Promise<PrivateAccount | undefined> {
    const [created] = await this.db
      .insert(privateAccounts)
      .values(input)
      .onConflictDoNothing()
      .returning(columns);
    if (created) return created;
    return this.find(input.userId, input.wallet, input.accountIndex);
  }
}
