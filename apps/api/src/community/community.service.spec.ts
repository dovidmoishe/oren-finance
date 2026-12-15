import {
  COMMUNITY_CACHE_MS,
  COMMUNITY_COUNT_CAP,
  COMMUNITY_STALE_MS,
  CommunityService,
  communityFloor,
} from './community.service';

describe('communityFloor', () => {
  it('rounds down and hides small counts', () => {
    expect(communityFloor(0)).toBeNull();
    expect(communityFloor(99)).toBeNull();
    expect(communityFloor(100)).toBe(100);
    expect(communityFloor(217)).toBe(200);
    expect(communityFloor(999)).toBe(950);
    expect(communityFloor(1_340)).toBe(1_300);
    expect(communityFloor(12_345)).toBe(12_000);
    expect(communityFloor(Number.NaN)).toBeNull();
  });
});

describe('CommunityService', () => {
  it('returns null without Privy credentials', async () => {
    await expect(new CommunityService(null).traders()).resolves.toBeNull();
  });

  it('counts up to the cap and caches for an hour', async () => {
    const count = jest.fn().mockResolvedValue(217);
    const service = new CommunityService(count);
    await expect(service.traders(0)).resolves.toBe(200);
    await expect(service.traders(COMMUNITY_CACHE_MS - 1)).resolves.toBe(200);
    expect(count).toHaveBeenCalledTimes(1);
    expect(count).toHaveBeenCalledWith(COMMUNITY_COUNT_CAP);
    count.mockResolvedValue(260);
    await expect(service.traders(COMMUNITY_CACHE_MS)).resolves.toBe(250);
  });

  it('shares one refresh between concurrent requests', async () => {
    let finish!: (value: number) => void;
    const count = jest.fn(
      () => new Promise<number>((resolve) => (finish = resolve)),
    );
    const service = new CommunityService(count);
    const first = service.traders(0);
    const second = service.traders(0);
    finish(150);
    await expect(Promise.all([first, second])).resolves.toEqual([150, 150]);
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good count through a failed refresh, for a day', async () => {
    const count = jest.fn().mockResolvedValueOnce(300);
    const service = new CommunityService(count);
    await service.traders(0);
    count.mockRejectedValue(new Error('privy down'));
    await expect(service.traders(COMMUNITY_CACHE_MS)).resolves.toBe(300);
    await expect(service.traders(COMMUNITY_STALE_MS)).resolves.toBeNull();
  });
});
