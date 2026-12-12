import {
  fetchTiingoDaily,
  parseTiingoBars,
  TiingoRateLimitError,
  TiingoRequestError,
  TiingoUnknownTickerError,
  tiingoTicker,
} from './tiingo';

const row = {
  date: '2026-12-09T00:00:00.000Z',
  close: 400,
  adjOpen: 99,
  adjHigh: 101,
  adjLow: 98,
  adjClose: 100,
  adjVolume: 5000,
};

const respond = (status: number, body: unknown = []) =>
  jest.fn(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  ) as unknown as typeof fetch; // a fake of the one fetch call made

describe('tiingo', () => {
  it('spells share classes with a dash', () => {
    expect(tiingoTicker(' brk.b ')).toBe('BRK-B');
  });

  it('keeps the adjusted prices and drops malformed rows', () => {
    expect(
      parseTiingoBars([row, { date: 'x', adjClose: 'nope' }, null]),
    ).toEqual([
      {
        date: row.date,
        open: 99,
        high: 101,
        low: 98,
        close: 100,
        volume: 5000,
      },
    ]);
    expect(parseTiingoBars({ detail: 'error' })).toEqual([]);
  });

  it('sends the token only as a header', async () => {
    const fetchImpl = respond(200, [row]);
    await fetchTiingoDaily(
      'secret',
      'BRK.B',
      '1998-01-01',
      '2026-12-10',
      fetchImpl,
    );
    const [url, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0] as [
      URL,
      RequestInit,
    ]; // the call made above
    expect(String(url)).toBe(
      'https://api.tiingo.com/tiingo/daily/BRK-B/prices?startDate=1998-01-01&endDate=2026-12-10',
    );
    expect(String(url)).not.toContain('secret');
    expect(init.headers).toMatchObject({ Authorization: 'Token secret' });
  });

  it('types the failures', async () => {
    await expect(
      fetchTiingoDaily('t', 'X', 'a', 'b', respond(429)),
    ).rejects.toBeInstanceOf(TiingoRateLimitError);
    await expect(
      fetchTiingoDaily('t', 'OPENAI', 'a', 'b', respond(404)),
    ).rejects.toBeInstanceOf(TiingoUnknownTickerError);
    await expect(
      fetchTiingoDaily('t', 'X', 'a', 'b', respond(503)),
    ).rejects.toBeInstanceOf(TiingoRequestError);
  });
});
