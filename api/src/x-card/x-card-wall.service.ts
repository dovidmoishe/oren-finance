import { BadRequestException, Injectable } from '@nestjs/common';
import type { XCardWallResponse } from '../../types/x-card';
import { toCard } from './x-card.card';
import { decodeWallCursor, encodeWallCursor } from './x-card.wall-cursor';
import { XCardWallRepository } from './x-card-wall.repository';

/** Cards per wall page. */
export const WALL_PAGE_SIZE = 24;
/** How long the wall's total is reused, so a burst of page loads runs one count. */
export const WALL_TOTAL_TTL_MS = 30_000;

/** The public wall of posts cards, newest first. */
@Injectable()
export class XCardWallService {
  private total?: { value: Promise<number>; until: number };

  constructor(private readonly wall: XCardWallRepository) {}

  /** One page of the wall; `before` is the `next` of the previous page. 400 on junk. */
  async page(before?: string, now = Date.now()): Promise<XCardWallResponse> {
    const serial = before === undefined ? undefined : decodeWallCursor(before);
    if (before !== undefined && serial === undefined)
      throw new BadRequestException('Unknown wall page.');
    // One extra row says whether another page follows.
    const [rows, total] = await Promise.all([
      this.wall.page(serial, WALL_PAGE_SIZE + 1),
      this.totalCards(now),
    ]);
    const cards = rows.slice(0, WALL_PAGE_SIZE);
    const last = cards[cards.length - 1];
    return {
      total,
      cards: cards.map(toCard),
      ...(rows.length > WALL_PAGE_SIZE && last
        ? { next: encodeWallCursor(last.serial) }
        : {}),
    };
  }

  /** The wall's total, counted at most once per WALL_TOTAL_TTL_MS; a failed count isn't kept. */
  private totalCards(now: number): Promise<number> {
    if (this.total && now < this.total.until) return this.total.value;
    const value = this.wall.count();
    const entry = { value, until: now + WALL_TOTAL_TTL_MS };
    this.total = entry;
    value.catch(() => {
      // Documented fallback: the failure reaches this request; the next one counts again.
      if (this.total === entry) this.total = undefined;
    });
    return value;
  }
}
