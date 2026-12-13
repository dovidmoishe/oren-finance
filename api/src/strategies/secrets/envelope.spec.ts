import { randomBytes } from 'node:crypto';
import {
  newDataKey,
  open,
  parseKeyring,
  seal,
  SealOpenError,
  unwrapDataKey,
  wrapDataKey,
} from './envelope';
import { scriptStrategyKeyring } from './script-keyring';

const b64 = () => randomBytes(32).toString('base64');

describe('strategy envelope', () => {
  const key = newDataKey();
  const sealed = seal(
    key,
    'alice',
    'strategy_draft.thesis',
    3,
    'buy QQQ',
    'row1',
  );

  it('opens only for the owner, field and key version it was sealed for', () => {
    // Catches dropping the additional data: a value copied to another
    // account or column, or relabelled to another key version, must not open.
    expect(open(key, 'alice', 'strategy_draft.thesis', sealed, 'row1')).toBe(
      'buy QQQ',
    );
    expect(() =>
      open(key, 'alice', 'strategy_draft.thesis', sealed, 'row2'),
    ).toThrow(SealOpenError);
    expect(sealed).not.toContain('buy QQQ');
    expect(() =>
      open(key, 'bob', 'strategy_draft.thesis', sealed, 'row1'),
    ).toThrow(SealOpenError);
    expect(() => open(key, 'alice', 'strategy.thesis', sealed, 'row1')).toThrow(
      SealOpenError,
    );
    const relabelled = sealed.replace('oren:enc:v1:3:', 'oren:enc:v1:4:');
    expect(() =>
      open(key, 'alice', 'strategy_draft.thesis', relabelled, 'row1'),
    ).toThrow(SealOpenError);
  });

  it('refuses a tampered value or the wrong key', () => {
    const body = sealed.slice(sealed.lastIndexOf(':') + 1);
    const bytes = Buffer.from(body, 'base64url');
    bytes[14] ^= 1;
    const tampered = sealed.replace(body, bytes.toString('base64url'));
    expect(() =>
      open(key, 'alice', 'strategy_draft.thesis', tampered, 'row1'),
    ).toThrow(SealOpenError);
    expect(() =>
      open(newDataKey(), 'alice', 'strategy_draft.thesis', sealed, 'row1'),
    ).toThrow(SealOpenError);
  });

  it('binds a wrapped owner key to its owner, version and master key', () => {
    const ring = parseKeyring(`k1:${b64()},k2:${b64()}`, undefined);
    const k1 = ring.keys.get('k1')!;
    const wrapped = wrapDataKey(k1, 'alice', 1, key);
    expect(unwrapDataKey(k1, 'alice', 1, wrapped).equals(key)).toBe(true);
    expect(() => unwrapDataKey(k1, 'bob', 1, wrapped)).toThrow(SealOpenError);
    expect(() => unwrapDataKey(k1, 'alice', 2, wrapped)).toThrow(SealOpenError);
    expect(() =>
      unwrapDataKey(ring.keys.get('k2')!, 'alice', 1, wrapped),
    ).toThrow(SealOpenError);
  });

  it('parses the keyring, defaulting to the first key, and never echoes key material', () => {
    const secret = b64();
    expect(
      parseKeyring(`new:${b64()}, old:${secret}`, undefined).active.id,
    ).toBe('new');
    expect(parseKeyring(`new:${b64()},old:${secret}`, 'old').active.id).toBe(
      'old',
    );
    const failures = [
      `k1:${secret.slice(0, 20)}`,
      `${secret}`,
      `k1:${secret},k1:${secret}`,
      '',
    ].map((raw) => {
      try {
        parseKeyring(raw, undefined);
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    });
    expect(
      failures.every((m) => m !== null && !m.includes(secret.slice(0, 12))),
    ).toBe(true);
    expect(() => parseKeyring(`k1:${secret}`, 'k9')).toThrow('"k9"');
  });

  it('reads a script keyring with the blank lines .env.example ships as unset', () => {
    // Catches handing raw process.env values to the parser: a blank
    // STRATEGY_DATA_KEY_ACTIVE is "no choice", not a key id named "".
    const keys = `k1:${b64()},k2:${b64()}`;
    expect(
      scriptStrategyKeyring({
        STRATEGY_DATA_KEYS: keys,
        STRATEGY_DATA_KEY_ACTIVE: '',
      }).active.id,
    ).toBe('k1');
    expect(
      scriptStrategyKeyring({
        STRATEGY_DATA_KEYS: keys,
        STRATEGY_DATA_KEY_ACTIVE: ' k2 ',
      }).active.id,
    ).toBe('k2');
    // Blank keys are missing keys: a script never falls back to the public one.
    expect(() =>
      scriptStrategyKeyring({
        STRATEGY_DATA_KEYS: '',
        STRATEGY_DATA_KEY_ACTIVE: '',
      }),
    ).toThrow('STRATEGY_DATA_KEYS is required');
  });
});
