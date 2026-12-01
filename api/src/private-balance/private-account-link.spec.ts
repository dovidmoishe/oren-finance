import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import bs58 from 'bs58';
import {
  privateAccountLinkMessage,
  verifyPrivateAccountLink,
  type PrivateAccountLink,
} from './private-account-link';

const NOW = 1_800_000_000_000;
const APP = 'app-1';
const USER = 'did:privy:user-1';

function account() {
  const keys = generateKeyPairSync('ed25519');
  const raw = Buffer.from(
    keys.publicKey.export({ format: 'jwk' }).x!,
    'base64url',
  );
  return { address: bs58.encode(raw), privateKey: keys.privateKey };
}

const main = account();
const privateAccount = account();

function link(overrides: Partial<PrivateAccountLink> = {}): PrivateAccountLink {
  return {
    version: 1,
    appId: APP,
    userId: USER,
    wallet: main.address,
    privateAddress: privateAccount.address,
    accountIndex: 0,
    issuedAt: NOW - 1_000,
    validUntil: NOW + 60_000,
    ...overrides,
  };
}

function proof(
  value: PrivateAccountLink,
  signer: KeyObject = privateAccount.privateKey,
) {
  const message = privateAccountLinkMessage(value);
  return {
    message,
    signature: sign(null, Buffer.from(message), signer).toString('base64'),
  };
}

const expected = { appId: APP, userId: USER, wallet: main.address };

describe('verifyPrivateAccountLink', () => {
  it('accepts a fresh link signed by the private account', () => {
    expect(verifyPrivateAccountLink(proof(link()), expected, NOW)).toEqual(
      link(),
    );
  });

  it('refuses a link signed by any other key, including the main wallet', () => {
    expect(() =>
      verifyPrivateAccountLink(proof(link(), main.privateKey), expected, NOW),
    ).toThrow('did not sign');
    expect(() =>
      verifyPrivateAccountLink(
        proof(link(), account().privateKey),
        expected,
        NOW,
      ),
    ).toThrow('did not sign');
  });

  it.each([
    ['another user', { userId: 'did:privy:user-2' }],
    ['another wallet', { wallet: account().address }],
    ['another app', { appId: 'app-2' }],
    ['an expired window', { validUntil: NOW - 1 }],
    [
      'a future issue time',
      { issuedAt: NOW + 60_000, validUntil: NOW + 90_000 },
    ],
    ['a window over five minutes', { validUntil: NOW + 600_000 }],
  ])('refuses a link for %s', (_label, overrides) => {
    expect(() =>
      verifyPrivateAccountLink(proof(link(overrides)), expected, NOW),
    ).toThrow('expired or names a different account');
  });

  it('refuses the main wallet posing as its own private account', () => {
    expect(() =>
      verifyPrivateAccountLink(
        proof(link({ privateAddress: main.address }), main.privateKey),
        expected,
        NOW,
      ),
    ).toThrow('expired or names a different account');
  });

  it('refuses a changed message, a wrong domain and extra fields', () => {
    const good = proof(link());
    expect(() =>
      verifyPrivateAccountLink(
        {
          ...good,
          message: good.message.replace('"accountIndex":0', '"accountIndex":1'),
        },
        expected,
        NOW,
      ),
    ).toThrow('did not sign');
    expect(() =>
      verifyPrivateAccountLink(
        {
          ...good,
          message: good.message.replace(
            'Oren private account link',
            'Oren chat trading permission',
          ),
        },
        expected,
        NOW,
      ),
    ).toThrow('Wrong link domain');
    const padded = `Oren private account link\n${JSON.stringify({ ...link(), extra: 1 })}`;
    expect(() =>
      verifyPrivateAccountLink(
        {
          message: padded,
          signature: sign(
            null,
            Buffer.from(padded),
            privateAccount.privateKey,
          ).toString('base64'),
        },
        expected,
        NOW,
      ),
    ).toThrow();
  });

  it('refuses a signature that is not 64 canonical base64 bytes', () => {
    const good = proof(link());
    expect(() =>
      verifyPrivateAccountLink({ ...good, signature: 'AAAA' }, expected, NOW),
    ).toThrow('Invalid link signature');
  });
});
