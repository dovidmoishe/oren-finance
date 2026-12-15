import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { VersionedTransaction } from '@solana/web3.js';
import { APP_ENV, USDC_MINT } from '../config/constants';
import type { AppEnv } from '../config/env.schema';

const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
/** Helius Solana Privacy Rings: the shielded pool every deposit goes to. */
export const SHIELDED_POOL_PROGRAM =
  'ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW';
/** Compute unit price on an add, in micro-lamports: the floor and cap the Gloam SDK uses. */
const ADD_CU_PRICE = 20_000n;
const ADD_CU_PRICE_MAX = 1_000_000n;
/** Headroom over the live estimate, as the Gloam SDK applies it. */
const FEE_HEADROOM_PERCENT = 120n;

/**
 * The add's unit price from the relay's live estimate (Helius's recommended
 * price): plus 20%, at least 20,000 and at most 1,000,000 micro-lamports. The
 * same rule as Gloam SDK 0.10.1's own adds.
 */
export function addUnitPrice(estimate: unknown): bigint {
  if (
    typeof estimate !== 'number' ||
    !Number.isFinite(estimate) ||
    estimate <= 0
  )
    return ADD_CU_PRICE;
  const price = (BigInt(Math.ceil(estimate)) * FEE_HEADROOM_PERCENT) / 100n;
  return price < ADD_CU_PRICE
    ? ADD_CU_PRICE
    : price > ADD_CU_PRICE_MAX
      ? ADD_CU_PRICE_MAX
      : price;
}

const u32le = (value: number) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
};
const u64le = (value: bigint) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value, true);
  return bytes;
};

/** Every error code on a Rings SDK error and its causes. */
function ringsErrorCodes(error: unknown): Set<string> {
  const codes = new Set<string>();
  let current: unknown = error;
  for (
    let depth = 0;
    current && typeof current === 'object' && depth < 8;
    depth++
  ) {
    const item = current as {
      code?: unknown;
      causeCode?: unknown;
      causeCodes?: unknown;
      cause?: unknown;
    };
    for (const code of [
      item.code,
      item.causeCode,
      ...(Array.isArray(item.causeCodes) ? (item.causeCodes as unknown[]) : []),
    ])
      if (typeof code === 'string') codes.add(code);
    current = item.cause;
  }
  return codes;
}

// The Rings SDK and @solana/kit 8 are ESM only, so they load on first use.
const loadRings = () =>
  Promise.all([
    import('@heliuslabs/spr'),
    import('@heliuslabs/spr/client'),
    import('@heliuslabs/spr/addresses'),
    import('@solana/kit'),
  ]);
type Rings = Awaited<ReturnType<typeof loadRings>>;
type RingsClient = Awaited<ReturnType<Rings[0]['createSprClient']>>;

/**
 * The reviewed add is exactly: two compute-budget instructions and one call to
 * the shielded pool, paid and signed by the user's wallet alone. Anything else
 * the builder produced is refused before it can be stored for approval.
 */
export function assertPrivateAddShape(transaction: string, wallet: string) {
  const tx = VersionedTransaction.deserialize(
    Buffer.from(transaction, 'base64'),
  );
  const message = tx.message;
  const keys = message.staticAccountKeys.map((key) => key.toBase58());
  const programs = message.compiledInstructions.map(
    (instruction) => keys[instruction.programIdIndex],
  );
  const pool = programs.filter((id) => id === SHIELDED_POOL_PROGRAM).length;
  const budget = programs.filter((id) => id === COMPUTE_BUDGET_PROGRAM).length;
  if (
    message.version !== 0 ||
    message.header.numRequiredSignatures !== 1 ||
    keys[0] !== wallet ||
    message.addressTableLookups.length !== 0 ||
    pool !== 1 ||
    budget !== 2 ||
    programs.length !== 3
  )
    throw new ServiceUnavailableException(
      'Unable to prepare this add. Try again.',
    );
}

@Injectable()
export class RingsDepositBuilder {
  private readonly logger = new Logger(RingsDepositBuilder.name);
  private client?: Promise<RingsClient>;

  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  private rings([spr, sprClient]: Rings): Promise<RingsClient> {
    if (!this.client) {
      const base = `${this.env.GLOAM_SOLANA_BASE_URL}/api/solana`;
      this.client = spr.createSprClient({
        solanaRpcUrl: `${base}/rpc`,
        indexerUrl: `${base}/spr`,
        proverUrl: `${base}/spr`,
        proverTee: sprClient.SignedTeePolicy.forNetwork('mainnet'),
        commitment: 'confirmed',
      });
      // Drop a failed client so the next call retries; the caller awaiting it sees the error.
      this.client.catch(() => (this.client = undefined));
    }
    return this.client;
  }

  /** The relay's live price estimate, falling back to the floor when it cannot be read. */
  private async unitPrice(): Promise<bigint> {
    try {
      const res = await fetch(
        `${this.env.GLOAM_SOLANA_BASE_URL}/api/solana/relay`,
        { redirect: 'error', signal: AbortSignal.timeout(5_000) },
      );
      const json = (await res.json()) as { priorityMicroLamports?: unknown };
      return addUnitPrice(json.priorityMicroLamports);
    } catch (error) {
      this.logger.warn(
        `Relay price estimate failed; using floor: error=${error instanceof Error ? error.name : 'Error'}`,
      );
      return addUnitPrice(undefined);
    }
  }

  /**
   * An unsigned version 0 transaction that moves `amountAtomic` USDC from
   * `wallet` into the registered private account at `privateAddress`.
   * Needs no key: the recipient's shielded address is public in the registry.
   */
  async build(input: {
    wallet: string;
    privateAddress: string;
    amountAtomic: bigint;
  }): Promise<string> {
    const modules = await loadRings();
    const [spr, , addresses, kit] = modules;
    const client = await this.rings(modules);
    const main = kit.address(input.wallet);
    const mint = kit.address(USDC_MINT);
    const tokenProgram = kit.address(TOKEN_PROGRAM);

    let built: Awaited<ReturnType<typeof spr.buildDepositTransaction>>;
    try {
      built = await spr.buildDepositTransaction({
        client,
        feePayer: main,
        depositor: main,
        recipient: kit.address(input.privateAddress),
        amount: input.amountAtomic,
        asset: mint,
        splTokenAccount: await addresses.getAssociatedTokenAddress(
          main,
          mint,
          tokenProgram,
        ),
        splTokenProgram: tokenProgram,
        // The mint's one-time pool setup is not a user's to pay for.
        createSplInterface: false,
      });
    } catch (error) {
      if (ringsErrorCodes(error).has('WALLET_RECIPIENT_NOT_REGISTERED'))
        throw new BadRequestException(
          'Open your private balance before adding money.',
        );
      throw new ServiceUnavailableException(
        'Unable to prepare this add. Try again.',
      );
    }

    // The Rings SDK builds a version 1 transaction. Privy and the approval
    // path sign version 0, so rebuild it with the same instructions and the
    // compute limit moved into compute-budget instructions.
    const compiled = kit
      .getCompiledTransactionMessageDecoder()
      .decode(built.messageBytes);
    const message = kit.decompileTransactionMessage(
      compiled as never,
    ) as unknown as {
      instructions: readonly unknown[];
      config?: { computeUnitLimit?: number };
    };
    const units = message.config?.computeUnitLimit ?? 200_000;
    const [lifetime, unitPrice] = await Promise.all([
      client.getLatestBlockhash(),
      this.unitPrice(),
    ]);
    const budgetProgram = kit.address(COMPUTE_BUDGET_PROGRAM);
    const instructions = [
      {
        programAddress: budgetProgram,
        data: Uint8Array.of(2, ...u32le(units)),
      },
      {
        programAddress: budgetProgram,
        data: Uint8Array.of(3, ...u64le(unitPrice)),
      },
      ...message.instructions,
    ];
    const v0 = kit.pipe(
      kit.createTransactionMessage({ version: 0 }),
      (m) => kit.setTransactionMessageFeePayer(main, m),
      (m) =>
        kit.setTransactionMessageLifetimeUsingBlockhash(lifetime as never, m),
      (m) => kit.appendTransactionMessageInstructions(instructions as never, m),
    );
    const wire = kit
      .getTransactionEncoder()
      .encode(kit.compileTransaction(v0 as never));
    return Buffer.from(wire).toString('base64');
  }
}
