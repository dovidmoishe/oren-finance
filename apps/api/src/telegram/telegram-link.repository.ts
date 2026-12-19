import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { telegramLinkCodes, telegramLinks } from '../database/schema';

export type TelegramLink = typeof telegramLinks.$inferSelect;

/** Who pressed Start, as Telegram reported them. */
export interface TelegramChatOwner {
  chatId: number;
  telegramUserId: number;
  username?: string;
}

export type ClaimResult =
  | { kind: 'linked'; userId: string }
  /** Unknown, used or expired: all answered the same way. */
  | { kind: 'refused' }
  /** The chat is linked to another account; the code stays unused. */
  | { kind: 'chat_taken' };

/** Thrown inside the claim transaction to roll the claim back. */
class ChatTakenError extends Error {
  override name = 'ChatTakenError';
}

function isUniqueViolation(error: unknown): boolean {
  const { code, cause } = error as { code?: string; cause?: { code?: string } };
  return code === '23505' || cause?.code === '23505';
}

/** The only place that queries `telegram_links` and `telegram_link_codes`. */
@Injectable()
export class TelegramLinkRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  findByUser(userId: string): Promise<TelegramLink | undefined> {
    return this.db
      .select()
      .from(telegramLinks)
      .where(eq(telegramLinks.userId, userId))
      .then(([row]) => row);
  }

  findByChat(chatId: number): Promise<TelegramLink | undefined> {
    return this.db
      .select()
      .from(telegramLinks)
      .where(eq(telegramLinks.chatId, chatId))
      .then(([row]) => row);
  }

  /** Stores a new code's hash. The user's earlier unused codes stop working. */
  async createCode(userId: string, codeHash: string, expiresAt: Date) {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(telegramLinkCodes)
        .where(
          and(
            eq(telegramLinkCodes.userId, userId),
            isNull(telegramLinkCodes.usedAt),
          ),
        );
      await tx
        .insert(telegramLinkCodes)
        .values({ codeHash, userId, expiresAt });
    });
  }

  /**
   * Claims an unused, unexpired code and binds the chat to its user, in one
   * transaction. The claim is a single conditional update, so two concurrent
   * claims of one code bind at most once. A chat linked to another account
   * rolls the claim back. Linking again replaces the user's earlier chat.
   */
  async claimAndLink(
    codeHash: string,
    owner: TelegramChatOwner,
  ): Promise<ClaimResult> {
    try {
      return await this.db.transaction(async (tx) => {
        const [claimed] = await tx
          .update(telegramLinkCodes)
          .set({ usedAt: new Date() })
          .where(
            and(
              eq(telegramLinkCodes.codeHash, codeHash),
              isNull(telegramLinkCodes.usedAt),
              gt(telegramLinkCodes.expiresAt, new Date()),
            ),
          )
          .returning({ userId: telegramLinkCodes.userId });
        if (!claimed) return { kind: 'refused' } as const;
        const [current] = await tx
          .select({ userId: telegramLinks.userId })
          .from(telegramLinks)
          .where(eq(telegramLinks.chatId, owner.chatId));
        if (current && current.userId !== claimed.userId)
          throw new ChatTakenError();
        const values = {
          chatId: owner.chatId,
          telegramUserId: owner.telegramUserId,
          username: owner.username ?? null,
          linkedAt: new Date(),
          active: true,
          threadId: null,
        };
        await tx
          .insert(telegramLinks)
          .values({ userId: claimed.userId, ...values })
          .onConflictDoUpdate({ target: telegramLinks.userId, set: values });
        return { kind: 'linked', userId: claimed.userId } as const;
      });
    } catch (error) {
      // Another account linked this chat between our check and insert.
      if (error instanceof ChatTakenError || isUniqueViolation(error))
        return { kind: 'chat_taken' };
      throw error;
    }
  }

  /** Removes the user's link. True when there was one. */
  async unlinkUser(userId: string): Promise<boolean> {
    const rows = await this.db
      .delete(telegramLinks)
      .where(eq(telegramLinks.userId, userId))
      .returning({ userId: telegramLinks.userId });
    return rows.length > 0;
  }

  /** Removes the chat's link. True when there was one. */
  async unlinkChat(chatId: number): Promise<boolean> {
    const rows = await this.db
      .delete(telegramLinks)
      .where(eq(telegramLinks.chatId, chatId))
      .returning({ userId: telegramLinks.userId });
    return rows.length > 0;
  }

  /** The Oren thread the chat continues from now on; null starts a fresh one. */
  async setThread(chatId: number, threadId: string | null) {
    await this.db
      .update(telegramLinks)
      .set({ threadId })
      .where(eq(telegramLinks.chatId, chatId));
  }

  /** Telegram refused the chat (403): stop sending until the user writes again. */
  async setActive(chatId: number, active: boolean) {
    await this.db
      .update(telegramLinks)
      .set({ active })
      .where(
        and(
          eq(telegramLinks.chatId, chatId),
          eq(telegramLinks.active, !active),
        ),
      );
  }
}
