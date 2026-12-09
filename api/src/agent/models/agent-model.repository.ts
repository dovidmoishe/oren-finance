import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import { userPreferences } from '../../database/schema';

/**
 * The chat model a user picked, on `user_preferences.agent_model`. A user with
 * no settings row gets one with every email off, so saving a model never
 * signs anyone up for anything.
 */
@Injectable()
export class AgentModelRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async find(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ agentModel: userPreferences.agentModel })
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId));
    return row?.agentModel ?? null;
  }

  async save(userId: string, agentModel: string): Promise<void> {
    await this.db
      .insert(userPreferences)
      .values({
        userId,
        sectors: [],
        morningBrief: false,
        breakingNews: false,
        briefTime: '08:00',
        timeZone: 'UTC',
        agentModel,
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { agentModel },
      });
  }
}
