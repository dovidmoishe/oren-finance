import { BoundedTtlMap } from './bounded-ttl-map';

describe('BoundedTtlMap', () => {
  it('returns a value until it expires, then forgets it', () => {
    const map = new BoundedTtlMap<string, number>(1_000, 10);
    map.set('a', 1, 0);
    expect(map.get('a', 999)).toBe(1);
    expect(map.get('a', 1_000)).toBeUndefined();
    expect(map.size).toBe(0);
  });

  it('drops the least recently used entry past its capacity', () => {
    const map = new BoundedTtlMap<string, number>(60_000, 2);
    map.set('a', 1, 0);
    map.set('b', 2, 0);
    expect(map.get('a', 1)).toBe(1); // `b` is now the oldest
    map.set('c', 3, 2);
    expect(map.size).toBe(2);
    expect(map.get('b', 3)).toBeUndefined();
    expect(map.get('a', 3)).toBe(1);
    expect(map.get('c', 3)).toBe(3);
  });

  it('restarts the expiry when a key is set again, and deletes on request', () => {
    const map = new BoundedTtlMap<string, number>(1_000, 10);
    map.set('a', 1, 0);
    map.set('a', 2, 900);
    expect(map.get('a', 1_500)).toBe(2);
    map.delete('a');
    expect(map.get('a', 1_500)).toBeUndefined();
  });
});
