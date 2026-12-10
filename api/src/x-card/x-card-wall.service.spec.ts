import { BadRequestException } from '@nestjs/common';
import type { XCardRow } from './x-card.repository';
import { encodeWallCursor } from './x-card.wall-cursor';
import type { XCardWallRepository } from './x-card-wall.repository';
import {
  WALL_PAGE_SIZE,
  WALL_TOTAL_TTL_MS,
  XCardWallService,
} from './x-card-wall.service';

function card(serial: number): XCardRow {
  return {
    id: `card${String(serial).padStart(8, '0')}`,
    serial,
    createdBy: 'did:privy:maker',
    xUserId: `x-${serial}`,
    xUsername: `user${serial}`,
    xName: `User ${serial}`,
    avatarUrl: null,
    label: null,
    picks: [{ assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks', posts: 2 }],
    basket: null,
    postsRead: 30,
    source: 'posts',
    referredBy: null,
    postClicks: 0,
    shareClicks: 0,
    downloads: 0,
    linkCopies: 0,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    deletedAt: null,
  };
}

/** A wall of cards numbered 1..n, as the repository answers it. */
function setup(n: number) {
  const serials = Array.from({ length: n }, (_, i) => n - i);
  const wall = {
    page: jest.fn((before: number | undefined, limit: number) =>
      Promise.resolve(
        serials
          .filter((serial) => before === undefined || serial < before)
          .slice(0, limit)
          .map(card),
      ),
    ),
    count: jest.fn(() => Promise.resolve(n)),
  };
  return {
    wall,
    service: new XCardWallService(wall as unknown as XCardWallRepository),
  };
}

describe('XCardWallService', () => {
  it('pages newest first, 24 at a time, with no next on the last page', async () => {
    const { service } = setup(WALL_PAGE_SIZE + 5);
    const first = await service.page();
    expect(first.total).toBe(29);
    expect(first.cards).toHaveLength(WALL_PAGE_SIZE);
    expect(first.cards[0].number).toBe(29);
    expect(first.cards[WALL_PAGE_SIZE - 1].number).toBe(6);
    expect(first.next).toBe(encodeWallCursor(6));
    // The public card shape: no maker.
    expect(first.cards[0]).not.toHaveProperty('createdBy');
    const last = await service.page(first.next);
    expect(last.cards.map((c) => c.number)).toEqual([5, 4, 3, 2, 1]);
    expect(last).not.toHaveProperty('next');
  });

  it('has no next when the wall is exactly one page', async () => {
    const { service } = setup(WALL_PAGE_SIZE);
    const page = await service.page();
    expect(page.cards).toHaveLength(WALL_PAGE_SIZE);
    expect(page).not.toHaveProperty('next');
  });

  it('refuses a cursor it did not make with a 400, before any query', async () => {
    const { service, wall } = setup(3);
    for (const junk of ['', '25', 'abc', 'a'.repeat(64)])
      await expect(service.page(junk)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    expect(wall.page).not.toHaveBeenCalled();
    expect(wall.count).not.toHaveBeenCalled();
  });

  it('counts the total once per 30 seconds, even for a burst', async () => {
    const { service, wall } = setup(3);
    const now = 1_000_000;
    await Promise.all([
      service.page(undefined, now),
      service.page(undefined, now),
    ]);
    await service.page(undefined, now + WALL_TOTAL_TTL_MS - 1);
    expect(wall.count).toHaveBeenCalledTimes(1);
    wall.count.mockResolvedValueOnce(4);
    expect((await service.page(undefined, now + WALL_TOTAL_TTL_MS)).total).toBe(
      4,
    );
    expect(wall.count).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failed count', async () => {
    const { service, wall } = setup(3);
    wall.count.mockRejectedValueOnce(new Error('db down'));
    await expect(service.page(undefined, 0)).rejects.toThrow('db down');
    expect((await service.page(undefined, 1)).total).toBe(3);
    expect(wall.count).toHaveBeenCalledTimes(2);
  });
});
