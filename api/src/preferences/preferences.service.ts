import { BadRequestException, Injectable } from '@nestjs/common';
import { interestIds } from '../../types/sectors';
import { nextBrief } from '../notifications/schedule';
import { parsePreferences } from './preferences';
import {
  PreferencesRepository,
  type StoredPreferences,
} from './preferences.repository';

type Account = {
  userId: string;
  emailVerified: boolean;
  /** Linked Solana wallets, so confirmed trades can be matched to the account. */
  solanaWallets: string[];
};

export type PreferencesResponse = {
  preferences: StoredPreferences | null;
  emailEligible: boolean;
  supportedInterests: typeof interestIds;
};

@Injectable()
export class PreferencesService {
  constructor(private readonly repository: PreferencesRepository) {}

  async get(account: Account): Promise<PreferencesResponse> {
    return {
      preferences: await this.repository.find(account.userId),
      emailEligible: account.emailVerified,
      supportedInterests: interestIds,
    };
  }

  async update(account: Account, body: unknown): Promise<PreferencesResponse> {
    const preferences = parsePreferences(body);
    if (
      !account.emailVerified &&
      (preferences.morningBrief ||
        preferences.breakingNews ||
        preferences.tradeReceipts)
    ) {
      throw new BadRequestException('A verified email is required for updates');
    }
    const due = preferences.morningBrief
      ? nextBrief(new Date(), preferences.briefTime, preferences.timeZone)
      : null;
    return {
      preferences: await this.repository.upsert(
        account.userId,
        preferences,
        due,
        account.solanaWallets,
      ),
      emailEligible: account.emailVerified,
      supportedInterests: interestIds,
    };
  }
}
