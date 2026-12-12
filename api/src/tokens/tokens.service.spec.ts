import { TokensService } from './tokens.service';

describe('TokensService equity boundaries', () => {
  it('rejects a non-equity asset detail', async () => {
    const client = {
      get: jest.fn().mockResolvedValue({
        assetId: 'zcash',
        ticker: 'ZEC',
        name: 'Zcash',
        category: 'cryptocurrency',
      }),
    };

    const service = new TokensService(client as never);

    await expect(service.getStock('zcash')).rejects.toThrow(
      'Equity asset not found: zcash',
    );
  });

  it('does not turn a resolved crypto mint into a portfolio equity', async () => {
    const client = {
      get: jest
        .fn()
        .mockResolvedValueOnce({ assetId: 'zcash' })
        .mockResolvedValueOnce({
          assetId: 'zcash',
          ticker: 'ZEC',
          name: 'Zcash',
          category: 'cryptocurrency',
        }),
    };

    const service = new TokensService(client as never);

    await expect(service.resolveMint('zec-mint')).resolves.toBeNull();
  });

  it('keeps a resolved tokenized equity mint', async () => {
    const client = {
      get: jest
        .fn()
        .mockResolvedValueOnce({ assetId: 'nvidia' })
        .mockResolvedValueOnce({
          assetId: 'nvidia',
          ticker: 'NVDA',
          name: 'NVIDIA',
          category: 'equity',
          variants: [
            {
              mint: 'nvda-mint',
              kind: 'tokenized_equity',
              symbol: 'NVDAx',
            },
          ],
        }),
    };

    const service = new TokensService(client as never);

    await expect(service.resolveMint('nvda-mint')).resolves.toMatchObject({
      id: 'nvidia',
      ticker: 'NVDA',
    });
  });
});

describe('TokensService curated stocks', () => {
  const nvidia = {
    assetId: 'nvidia',
    symbol: 'NVDA',
    name: 'NVIDIA',
    category: 'equity',
  };
  const cloudflare = {
    assetId: 'cloudflare',
    symbol: 'NET',
    name: 'Cloudflare',
    category: 'equity',
  };
  const mintRow = {
    assetId: 'solana-NETqruv6aqCknkyHpuMCBiBM3kxkhTEMPqhqNNUWFUe',
    category: 'equity',
  };
  const ondoRow = { assetId: 'stock-ztay65fc', category: 'equity' };

  function clientFor(routes: Record<string, unknown>) {
    return {
      get: jest.fn((path: string, params?: { q?: string }) => {
        const key = params?.q ? `${path}?q=${params.q}` : path;
        if (!(key in routes)) return Promise.reject(new Error(`no ${key}`));
        return Promise.resolve(routes[key]);
      }),
    };
  }

  it('names rows that arrive as loose variants, once per stock', async () => {
    const client = clientFor({
      '/assets/curated': { assets: [nvidia, mintRow, ondoRow] },
      [`/assets/${mintRow.assetId}`]: {
        asset: { ...cloudflare, name: 'Cloudflare (Ondo Tokenized)' },
      },
      '/assets/stock-ztay65fc': { asset: cloudflare },
      '/assets/search?q=cloudflare': { results: [cloudflare] },
    });

    const stocks = await new TokensService(client as never).getStocks();

    expect(
      stocks.map(({ id, ticker, name }) => ({ id, ticker, name })),
    ).toEqual([
      { id: 'nvidia', ticker: 'NVDA', name: 'NVIDIA' },
      { id: 'cloudflare', ticker: 'NET', name: 'Cloudflare' },
    ]);
  });

  it('drops an unnamed row it cannot resolve rather than showing its mint', async () => {
    const client = clientFor({
      '/assets/curated': { assets: [nvidia, mintRow] },
    });

    const stocks = await new TokensService(client as never).getStocks();

    expect(stocks.map((stock) => stock.id)).toEqual(['nvidia']);
  });
});
