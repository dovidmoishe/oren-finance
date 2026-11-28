import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { waitlistSignups } from '../database/schema';

export type WaitlistStatus = 'pending' | 'confirmed' | 'unsubscribed';

export type WaitlistSignup = {
  id: string;
  status: WaitlistStatus;
  confirmationSentAt: Date | null;
};

const columns = {
  id: waitlistSignups.id,
  status: waitlistSignups.status,
  confirmationSentAt: waitlistSignups.confirmationSentAt,
};

@Injectable()
export class WaitlistRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Inserts a pending sign-up, or returns the existing row for that email. */
  async upsert(input: {
    list: string;
    email: string;
    source: string;
    consentVersion: string;
  }): Promise<WaitlistSignup & { created: boolean }> {
    const [created] = await this.db
      .insert(waitlistSignups)
      .values(input)
      .onConflictDoNothing({
        target: [waitlistSignups.list, waitlistSignups.email],
      })
      .returning(columns);
    if (created) return { ...(created as WaitlistSignup), created: true };
    const [existing] = await this.db
      .select(columns)
      .from(waitlistSignups)
      .where(
        and(
          eq(waitlistSignups.list, input.list),
          eq(waitlistSignups.email, input.email),
        ),
      )
      .limit(1);
    return { ...(existing as WaitlistSignup), created: false };
  }

  /** An unsubscribed email that signs up again starts over as pending, at the back of the line. */
  async reopen(id: string, source: string, consentVersion: string, at: Date) {
    await this.db
      .update(waitlistSignups)
      .set({
        status: 'pending',
        source,
        consentVersion,
        createdAt: at,
        unsubscribedAt: null,
        confirmedAt: null,
        confirmationSentAt: null,
      })
      .where(eq(waitlistSignups.id, id));
  }

  async markSent(id: string, at: Date) {
    await this.db
      .update(waitlistSignups)
      .set({ confirmationSentAt: at })
      .where(eq(waitlistSignups.id, id));
  }

  /** Confirms a pending sign-up. Returns false when the row is missing or unsubscribed. */
  async confirm(id: string, at: Date): Promise<boolean> {
    const [row] = await this.db
      .select(columns)
      .from(waitlistSignups)
      .where(eq(waitlistSignups.id, id))
      .limit(1);
    if (!row || row.status === 'unsubscribed') return false;
    if (row.status === 'pending') {
      await this.db
        .update(waitlistSignups)
        .set({ status: 'confirmed', confirmedAt: at })
        .where(
          and(
            eq(waitlistSignups.id, id),
            eq(waitlistSignups.status, 'pending'),
          ),
        );
    }
    return true;
  }

  async exists(id: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: waitlistSignups.id })
      .from(waitlistSignups)
      .where(eq(waitlistSignups.id, id))
      .limit(1);
    return Boolean(row);
  }

  async unsubscribe(id: string, at: Date): Promise<boolean> {
    const rows = await this.db
      .update(waitlistSignups)
      .set({ status: 'unsubscribed', unsubscribedAt: at })
      .where(eq(waitlistSignups.id, id))
      .returning({ id: waitlistSignups.id });
    return rows.length > 0;
  }
}
