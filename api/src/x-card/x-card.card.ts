import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { XCard } from '../../types/x-card';
import { planForCard } from './x-card.basket-plan';
import { normaliseXHandle } from './x-card.handle';
import type { XCardRow } from './x-card.repository';

/** A card id: 12 base64url characters. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;

export function toCard(row: XCardRow): XCard {
  return {
    id: row.id,
    number: row.serial,
    username: row.xUsername,
    name: row.xName,
    ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
    ...(row.label ? { label: row.label } : {}),
    picks: row.picks.map(({ assetId, ticker, name, logo, theme, posts }) => ({
      assetId,
      ticker,
      name,
      ...(logo ? { logo } : {}),
      ...(theme ? { theme } : {}),
      posts,
    })),
    source: row.source,
    postsRead: row.postsRead,
    // Cards made before baskets have no stored plan: they read as an equal split.
    basket: planForCard(row.picks, row.basket),
    createdAt: row.createdAt.toISOString(),
  };
}

/** The username in what was typed, or a 400 that says what is accepted. */
export function parseHandle(input: string): string {
  const handle = normaliseXHandle(input);
  if (!handle)
    throw new BadRequestException(
      'Enter an X username (letters, numbers and _, up to 15) or an x.com profile link.',
    );
  return handle;
}

export function newCardId(): string {
  return randomBytes(9).toString('base64url');
}

/** A referral is only ever a card id; anything else is ignored rather than refused. */
export function referral(ref: string | undefined): string | undefined {
  return ref && ID_PATTERN.test(ref) ? ref : undefined;
}
