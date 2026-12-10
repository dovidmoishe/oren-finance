import {
  XApiAuthError,
  XApiBusyError,
  XApiClient,
  XApiNotFoundError,
  XApiUnavailableError,
  unbilled,
} from './x-api.client';

/** Fakes X's HTTP answer: the network is the only edge faked here. */
function answer(status: number, body: unknown) {
  return jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

describe('XApiClient errors', () => {
  const client = new XApiClient('token', 'https://x.test/2/');

  afterEach(() => jest.restoreAllMocks());

  it('reads a profile', async () => {
    answer(200, {
      data: { id: '42', username: 'dave', name: 'Dave', protected: false },
    });
    await expect(client.profile('42')).resolves.toMatchObject({
      id: '42',
      username: 'dave',
      description: '',
    });
  });

  it('treats a 200 with errors and no profile as a missing or suspended account', async () => {
    answer(200, {
      errors: [
        {
          title: 'Forbidden',
          detail: 'User has been suspended: [42].',
          type: 'https://api.twitter.com/2/problems/resource-not-found',
        },
      ],
    });
    await expect(client.profile('42')).rejects.toBeInstanceOf(
      XApiNotFoundError,
    );
  });

  it('still treats an empty 200 as unavailable', async () => {
    answer(200, {});
    const error = await client.profile('42').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(XApiUnavailableError);
    expect(error).not.toBeInstanceOf(XApiAuthError);
  });

  it.each([401, 403])('reports %i as a refused token', async (status) => {
    answer(status, { title: 'Unauthorized' });
    const error = await client.profile('42').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(XApiAuthError);
    expect(error).toMatchObject({ status });
  });

  it.each([402, 429, 503])('reports %i as busy', async (status) => {
    answer(status, {});
    await expect(client.profile('42')).rejects.toBeInstanceOf(XApiBusyError);
  });
});

describe('unbilled', () => {
  it('refunds only requests X refused with a status', () => {
    for (const status of [402, 429, 500, 503])
      expect(unbilled(new XApiBusyError('refused', status))).toBe(true);
    expect(unbilled(new XApiAuthError(401))).toBe(true);
    expect(unbilled(new XApiAuthError(403))).toBe(true);
    // X may have served a request it never answered; a bad 2xx was served.
    expect(unbilled(new XApiBusyError('X did not answer'))).toBe(false);
    expect(unbilled(new XApiUnavailableError('unexpected shape'))).toBe(false);
    expect(unbilled(new XApiNotFoundError('gone'))).toBe(false);
    expect(unbilled(new Error('db down'))).toBe(false);
  });
});
