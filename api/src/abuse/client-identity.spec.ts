import { createHmac } from 'node:crypto';
import { hashClientValue, readClientIdentity } from './client-identity';

const SECRET = 'test-client-limit-secret-0123456789abcdef';
const DEVICE = '0b9a51f4-2c1e-4f7a-9d55-7f3c1e2b4a6d';
const FP = 'a'.repeat(64);

function request(
  headers: Record<string, string | string[] | undefined>,
  ip = '203.0.113.7',
) {
  return { headers, ip };
}

describe('readClientIdentity', () => {
  it('hashes every value with HMAC-SHA256 under the secret', () => {
    const identity = readClientIdentity(
      request({ 'x-oren-device': DEVICE, 'x-oren-fp': FP }),
      SECRET,
    );
    expect(identity.network).toBe(
      createHmac('sha256', SECRET).update('network\n203.0.113.7').digest('hex'),
    );
    expect(identity.device).toBe(hashClientValue(SECRET, 'device', DEVICE));
    expect(identity.fingerprint).toBe(
      hashClientValue(SECRET, 'fingerprint', FP),
    );
    for (const value of Object.values(identity))
      expect(value).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never returns a raw value', () => {
    const identity = readClientIdentity(
      request({
        'x-oren-device': DEVICE,
        'x-oren-fp': FP,
        'user-agent': 'Mozilla/5.0 Test',
      }),
      SECRET,
    );
    const text = JSON.stringify(identity);
    for (const raw of ['203.0.113.7', DEVICE, FP, 'Mozilla'])
      expect(text).not.toContain(raw);
  });

  it('changes every value when the secret changes', () => {
    const headers = { 'x-oren-device': DEVICE, 'x-oren-fp': FP };
    const one = readClientIdentity(request(headers), SECRET);
    const two = readClientIdentity(request(headers), `${SECRET}-rotated`);
    expect(two.network).not.toBe(one.network);
    expect(two.device).not.toBe(one.device);
    expect(two.fingerprint).not.toBe(one.fingerprint);
    expect(two.agent).not.toBe(one.agent);
  });

  it.each([
    ['too short', 'abc123'],
    ['too long', 'a'.repeat(65)],
    ['bad characters', 'abcdefgh-ijkl/mnop'],
    ['spaces inside', 'abcdefgh ijklmnop'],
    ['empty', ''],
  ])('drops a device header that is %s', (_label, value) => {
    expect(
      readClientIdentity(request({ 'x-oren-device': value }), SECRET).device,
    ).toBeUndefined();
  });

  it.each([
    ['uppercase', 'A'.repeat(64)],
    ['short', 'a'.repeat(63)],
    ['long', 'a'.repeat(65)],
    ['not hex', 'g'.repeat(64)],
  ])('drops a fingerprint header that is %s', (_label, value) => {
    expect(
      readClientIdentity(request({ 'x-oren-fp': value }), SECRET).fingerprint,
    ).toBeUndefined();
  });

  it('accepts the bounds of the device format and uses the first of repeated headers', () => {
    expect(
      readClientIdentity(request({ 'x-oren-device': 'a'.repeat(16) }), SECRET)
        .device,
    ).toBeDefined();
    expect(
      readClientIdentity(request({ 'x-oren-device': 'a'.repeat(64) }), SECRET)
        .device,
    ).toBeDefined();
    expect(
      readClientIdentity(
        request({ 'x-oren-device': [DEVICE, 'other-device-0000000'] }),
        SECRET,
      ).device,
    ).toBe(hashClientValue(SECRET, 'device', DEVICE));
  });

  it('groups IPv6 by /64 and IPv4-mapped addresses as IPv4', () => {
    const a = readClientIdentity(request({}, '2001:db8:1:2::1'), SECRET);
    const b = readClientIdentity(
      request({}, '2001:db8:1:2:ffff:eeee:dddd:cccc'),
      SECRET,
    );
    const c = readClientIdentity(request({}, '2001:db8:1:3::1'), SECRET);
    expect(a.network).toBe(b.network);
    expect(a.network).not.toBe(c.network);
    expect(
      readClientIdentity(request({}, '::ffff:203.0.113.7'), SECRET).network,
    ).toBe(readClientIdentity(request({}), SECRET).network);
  });

  it('falls back to the socket address', () => {
    expect(
      readClientIdentity(
        { headers: {}, socket: { remoteAddress: '203.0.113.7' } },
        SECRET,
      ).network,
    ).toBe(readClientIdentity(request({}), SECRET).network);
  });

  it('builds the agent from user agent, language and client hints', () => {
    const base = {
      'user-agent': 'UA',
      'accept-language': 'en',
      'sec-ch-ua-platform': '"macOS"',
      'sec-ch-ua-mobile': '?0',
    };
    const agent = readClientIdentity(request(base), SECRET).agent;
    for (const name of Object.keys(base))
      expect(
        readClientIdentity(request({ ...base, [name]: 'changed' }), SECRET)
          .agent,
      ).not.toBe(agent);
    expect(
      readClientIdentity(request({ ...base, 'x-other': 'ignored' }), SECRET)
        .agent,
    ).toBe(agent);
  });

  it('keeps a device id that equals another field apart from it', () => {
    expect(hashClientValue(SECRET, 'device', 'v')).not.toBe(
      hashClientValue(SECRET, 'network', 'v'),
    );
  });
});
