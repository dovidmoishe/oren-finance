import { z } from 'zod';
import { normalizePolicySemantics } from '../signer-gate/policy-semantics.cjs';
import { createHash, randomUUID } from 'node:crypto';
import { PrivyClient } from '@privy-io/node';
import { Connection, PublicKey, Transaction } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getMint,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  ACCOUNT_SIZE,
} from '@solana/spl-token';
import bs58 from 'bs58';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { QUOTE_TTL_MS, USDC_MINT } from '../config/constants';
import { assertFinancialExecutionEnabled } from '../config/deployment';

export class RewardsConfigurationError extends Error {}
export function setting(name: string) {
  const v = process.env[name]?.trim();
  if (!v) throw new RewardsConfigurationError('Missing ' + name);
  return v;
}
export type Award = {
  id: string;
  user_id: string;
  wallet: string;
  mint: string;
  allowed: string[];
  signed_tx: string | null;
  signature: string | null;
  raw_amount: string | null;
  expiry_height: string | null;
  prepared_slot: string | null;
};
export class Shortfall extends Error {
  constructor(
    message: string,
    readonly asset: string,
  ) {
    super(message);
  }
}
export class Treasury {
  readonly rpc = new Connection(setting('REWARDS_RPC_URL'), 'finalized');
  private readonly source = new PublicKey(setting('REWARDS_WALLET_ADDRESS'));
  private readonly client = new PrivyClient({
    appId: setting('REWARDS_PRIVY_APP_ID'),
    appSecret: setting('REWARDS_PRIVY_APP_SECRET'),
  });
  private readonly auth = new PrivyWalletAuth(
    setting('PRIVY_APP_ID'),
    setting('PRIVY_APP_SECRET'),
  );

  async prepare(a: Award) {
    assertFinancialExecutionEnabled();
    const recipient = new PublicKey(a.wallet),
      mint = new PublicKey(a.mint);
    if (!a.allowed.includes(a.mint) || recipient.equals(this.source))
      throw new Error('Invalid award');
    const identity = await this.auth.getNotificationIdentity(
      a.user_id,
      a.wallet,
    );
    if (identity.wallet !== a.wallet)
      throw new Error('Recipient ownership changed');
    const walletId = setting('REWARDS_WALLET_ID');
    const wallet = await this.client.wallets().get(walletId);
    const signer = wallet.additional_signers?.[0];
    if (
      wallet.chain_type !== 'solana' ||
      wallet.address !== this.source.toBase58() ||
      wallet.owner_id !== setting('REWARDS_OWNER_ID') ||
      wallet.owner_id === signer?.signer_id ||
      wallet.additional_signers?.length !== 1 ||
      signer?.signer_id !== setting('REWARDS_SIGNER_ID') ||
      signer.override_policy_ids?.length !== 1 ||
      signer.override_policy_ids[0] !== setting('REWARDS_POLICY_ID')
    )
      throw new Error('Treasury policy changed');
    const policy = await this.client
      .policies()
      .get(setting('REWARDS_POLICY_ID'));
    const digest = createHash('sha256')
      .update(JSON.stringify(normalizePolicySemantics(policy)))
      .digest('hex');
    if (
      policy.chain_type !== 'solana' ||
      !policy.owner_id ||
      policy.owner_id === signer.signer_id ||
      digest !== setting('REWARDS_POLICY_SHA256') ||
      !policy.rules.length ||
      policy.rules.some(
        (rule) =>
          rule.action === 'ALLOW' &&
          (rule.method !== 'signTransaction' || !rule.conditions.length),
      )
    )
      throw new Error('Treasury policy mismatch');
    const info = await this.rpc.getAccountInfo(mint);
    if (
      !info ||
      !(
        info.owner.equals(TOKEN_PROGRAM_ID) ||
        info.owner.equals(TOKEN_2022_PROGRAM_ID)
      )
    )
      throw new Error('Unsupported stock mint');
    const program = info.owner;
    const details = await getMint(this.rpc, mint, 'finalized', program);
    const url = new URL(
      (process.env.JUPITER_API_URL || 'https://api.jup.ag/swap/v1').replace(
        /\/$/,
        '',
      ) + '/quote',
    );
    url.search = new URLSearchParams({
      inputMint: USDC_MINT,
      outputMint: a.mint,
      amount: '5000000',
      slippageBps: '50',
    }).toString();
    const requestedAt = Date.now();
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
      headers: process.env.JUPITER_API_KEY
        ? { 'x-api-key': process.env.JUPITER_API_KEY }
        : {},
    });
    if (!response.ok) throw new Error('Quote unavailable');
    const quote = z
      .object({
        inputMint: z.literal(USDC_MINT),
        outputMint: z.literal(a.mint),
        inAmount: z.literal('5000000'),
        contextSlot: z.number().int().positive(),
        routePlan: z.array(z.unknown()).nonempty(),
        outAmount: z.string().regex(/^[1-9]\d{0,19}$/),
      })
      .parse(await response.json());
    if (
      Math.abs((await this.rpc.getSlot('confirmed')) - quote.contextSlot) > 100
    )
      throw new Error('Stale quote slot');
    const amount = BigInt(quote.outAmount);
    const from = getAssociatedTokenAddressSync(
      mint,
      this.source,
      false,
      program,
    );
    const to = getAssociatedTokenAddressSync(mint, recipient, false, program);
    const [sourceAccount, destination] = await this.rpc.getMultipleAccountsInfo(
      [from, to],
    );
    const available = sourceAccount
      ? BigInt((await this.rpc.getTokenAccountBalance(from)).value.amount)
      : 0n;
    if (available < amount)
      throw new Shortfall(
        'Top up ' + a.mint + ' by ' + (amount - available) + ' base units',
        a.mint,
      );
    const block = await this.rpc.getLatestBlockhashAndContext('finalized');
    const tx = new Transaction({
      feePayer: this.source,
      recentBlockhash: block.value.blockhash,
    });
    tx.add(
      createAssociatedTokenAccountIdempotentInstruction(
        this.source,
        to,
        recipient,
        mint,
        program,
      ),
      createTransferCheckedInstruction(
        from,
        mint,
        to,
        this.source,
        amount,
        details.decimals,
        [],
        program,
      ),
    );
    const fee = (await this.rpc.getFeeForMessage(tx.compileMessage())).value;
    if (fee === null) throw new Error('Fee unavailable');
    const rent = destination
      ? 0
      : await this.rpc.getMinimumBalanceForRentExemption(
          sourceAccount?.data.length ?? ACCOUNT_SIZE,
        );
    const balance = await this.rpc.getBalance(this.source);
    if (balance < fee + rent)
      throw new Shortfall(
        'Top up SOL by ' + (fee + rent - balance) + ' lamports',
        'SOL',
      );
    // Reject unsupported transfer hooks, frozen accounts or fee-bearing transfers before signing.
    const { value: simulation } = await this.rpc.simulateTransaction(tx);
    if (simulation.err) throw new Error('Reward transfer simulation failed');
    if (details.tlvData.length) {
      const { getTransferFeeConfig } = await import('@solana/spl-token');
      if (getTransferFeeConfig(details))
        throw new Error('Fee-bearing reward mint unsupported');
    }
    if (Date.now() - requestedAt > QUOTE_TTL_MS)
      throw new Error('Reward quote expired before signing');
    const result = await this.client
      .wallets()
      .solana()
      .signTransaction(walletId, {
        transaction: tx
          .serialize({ requireAllSignatures: false })
          .toString('base64'),
        authorization_context: {
          authorization_private_keys: [setting('REWARDS_AUTHORIZATION_KEY')],
        },
        idempotency_key: randomUUID(),
      });
    const signed = Transaction.from(
      Buffer.from(result.signed_transaction, 'base64'),
    );
    if (
      !signed.signature ||
      !signed.serializeMessage().equals(tx.serializeMessage()) ||
      !signed.verifySignatures()
    )
      throw new Error('Signature mismatch');
    return {
      bytes: signed.serialize().toString('base64'),
      signature: bs58.encode(signed.signature),
      amount: amount.toString(),
      decimals: details.decimals,
      slot: block.context.slot,
      height: block.value.lastValidBlockHeight,
    };
  }

  async reconcile(
    a: Award,
  ): Promise<
    | { state: 'paid' | 'retry' | 'failed'; fee: number; rent: number }
    | 'pending'
  > {
    assertFinancialExecutionEnabled();
    const sig = a.signature!;
    const receipt = await this.rpc.getParsedTransaction(sig, {
      commitment: 'finalized',
      maxSupportedTransactionVersion: 0,
    });
    if (receipt?.meta) {
      if (receipt.meta.err)
        return { state: 'failed' as const, fee: receipt.meta.fee, rent: 0 };
      const tokenAmount = (rows: typeof receipt.meta.preTokenBalances) =>
        (rows ?? [])
          .filter((r) => r.owner === a.wallet && r.mint === a.mint)
          .reduce((sum, r) => sum + BigInt(r.uiTokenAmount.amount), 0n);
      if (
        tokenAmount(receipt.meta.postTokenBalances) -
          tokenAmount(receipt.meta.preTokenBalances) !==
        BigInt(a.raw_amount!)
      )
        throw new Error('Review finalized token delivery');
      const fee = receipt.meta.fee;
      const rent =
        receipt.meta.preBalances[0] - receipt.meta.postBalances[0] - fee;
      return { state: 'paid' as const, fee, rent };
    }
    const finalized = await this.rpc.getEpochInfo('finalized');
    if (finalized.blockHeight === undefined) return 'pending';
    if (finalized.blockHeight <= Number(a.expiry_height)) {
      await this.rpc.sendRawTransaction(Buffer.from(a.signed_tx!, 'base64'), {
        maxRetries: 0,
      });
      return 'pending';
    }
    // Require complete finalized sender history across the validity window before replacing a signature.
    if ((await this.rpc.getFirstAvailableBlock()) > Number(a.prepared_slot))
      return 'pending';
    const status = await this.rpc.getSignatureStatuses([sig], {
      searchTransactionHistory: true,
    });
    if (status.value[0]) return 'pending';
    const history = await this.rpc.getSignaturesForAddress(
      this.source,
      { limit: 1000, minContextSlot: finalized.absoluteSlot },
      'finalized',
    );
    if (history.some((entry) => entry.signature === sig)) return 'pending';
    return history.length < 1000 ||
      history[history.length - 1].slot < Number(a.prepared_slot)
      ? { state: 'retry' as const, fee: 0, rent: 0 }
      : 'pending';
  }
}
