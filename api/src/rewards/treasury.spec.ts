import { Treasury, type Award } from './treasury';
jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

describe('reconciling a signed reward', () => {
  const award = {
    signature: 'original',
    wallet: 'recipient',
    mint: 'stock',
    raw_amount: '25',
    expiry_height: '100',
    prepared_slot: '50',
    signed_tx: Buffer.from('original bytes').toString('base64'),
  } as Award;
  const rpc = {
    getParsedTransaction: jest.fn(),
    getEpochInfo: jest.fn(),
    sendRawTransaction: jest.fn(),
    getFirstAvailableBlock: jest.fn(),
    getSignatureStatuses: jest.fn(),
    getSignaturesForAddress: jest.fn(),
  };
  const worker = Object.assign(Object.create(Treasury.prototype), {
    rpc,
    source: 'treasury',
  }) as Treasury;
  beforeEach(() => {
    jest.resetAllMocks();
    rpc.getEpochInfo.mockResolvedValue({ blockHeight: 101, absoluteSlot: 450 });
    rpc.getFirstAvailableBlock.mockResolvedValue(1);
    rpc.getSignatureStatuses.mockResolvedValue({
      context: { slot: 500 },
      value: [null],
    });
    rpc.getSignaturesForAddress.mockResolvedValue([]);
  });
  it('rebroadcasts the identical bytes while valid', async () => {
    rpc.getEpochInfo.mockResolvedValue({ blockHeight: 100, absoluteSlot: 440 });
    expect(await worker.reconcile(award)).toBe('pending');
    expect(rpc.sendRawTransaction).toHaveBeenCalledWith(
      Buffer.from('original bytes'),
      { maxRetries: 0 },
    );
  });
  it('keeps the original attempt when finalized history is unavailable or still indexing', async () => {
    rpc.getFirstAvailableBlock.mockResolvedValueOnce(51);
    expect(await worker.reconcile(award)).toBe('pending');
    rpc.getSignatureStatuses.mockResolvedValueOnce({
      context: { slot: 500 },
      value: [{ confirmationStatus: 'finalized' }],
    });
    expect(await worker.reconcile(award)).toBe('pending');
    rpc.getSignaturesForAddress.mockResolvedValueOnce([
      { signature: 'original', slot: 55 },
    ]);
    expect(await worker.reconcile(award)).toBe('pending');
    expect(await worker.reconcile(award)).toEqual({
      state: 'retry',
      fee: 0,
      rent: 0,
    });
  });
  it('anchors the expiry history lookup to the finalized observation', async () => {
    await worker.reconcile(award);
    expect(rpc.getSignaturesForAddress).toHaveBeenCalledWith(
      'treasury',
      { limit: 1000, minContextSlot: 450 },
      'finalized',
    );
    rpc.getParsedTransaction.mockResolvedValue({
      meta: { err: { InstructionError: [0, 'Custom'] }, fee: 5000 },
    });
    expect(await worker.reconcile(award)).toEqual({
      state: 'failed',
      fee: 5000,
      rent: 0,
    });
  });
  it('requires the exact finalized token delta before issuing a receipt', async () => {
    const balance = (qty: string) => ({
      owner: 'recipient',
      mint: 'stock',
      uiTokenAmount: { amount: qty },
    });
    const meta = {
      err: null,
      fee: 5000,
      preBalances: [12_000],
      postBalances: [7000],
      preTokenBalances: [balance('100')],
      postTokenBalances: [balance('124')],
    };
    rpc.getParsedTransaction.mockResolvedValue({ meta });
    await expect(worker.reconcile(award)).rejects.toThrow(
      'Review finalized token delivery',
    );
    meta.postTokenBalances = [balance('125')];
    expect(await worker.reconcile(award)).toEqual({
      state: 'paid',
      fee: 5000,
      rent: 0,
    });
  });
});
