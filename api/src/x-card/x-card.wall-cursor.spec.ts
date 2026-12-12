import { decodeWallCursor, encodeWallCursor } from './x-card.wall-cursor';

describe('wall cursors', () => {
  it('round-trips a collector number', () => {
    for (const serial of [1, 25, 2_147_483_647])
      expect(decodeWallCursor(encodeWallCursor(serial))).toBe(serial);
  });

  it('is opaque: not the bare number', () => {
    expect(encodeWallCursor(25)).not.toContain('25');
  });

  it('refuses anything it did not make', () => {
    const b64 = (text: string) => Buffer.from(text).toString('base64url');
    for (const junk of [
      '',
      '25',
      'not a cursor',
      `${encodeWallCursor(25)}=`,
      `${encodeWallCursor(25)}A`,
      b64('w1:0'),
      b64('w1:025'),
      b64('w1:-1'),
      b64('w1:2147483648'),
      b64('w1:99999999999'),
      b64('w2:25'),
      b64('w1:25 '),
      Buffer.from('w1:25').toString('base64'),
      'a'.repeat(200),
    ])
      expect(decodeWallCursor(junk)).toBeUndefined();
  });
});
