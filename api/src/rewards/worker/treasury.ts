import { createHash, randomUUID } from 'node:crypto';
import { PrivyClient } from '@privy-io/node';
import {
  ACCOUNT_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  getMint,
  getTransferFeeConfig,
} from '@solana/spl-token';
import {
  type Connection,
  PublicKey,
  type TokenBalance,
  Transaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import { asRawAmount, type RawAmount } from '../../common/amount';
import type { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import { QUOTE_TTL_MS, USDC_MINT } from '../../config/constants';
import { assertFinancialExecutionEnabled } from '../../config/deployment';
import type { TreasurySettings } from '../../config/rewards-worker-env';
import type { JupiterClient } from '../../execution/jupiter/jupiter.client';
import { normalizePolicySemantics } from '../../signer-gate/policy-semantics.cjs';
import {
  assertFreshQuoteSlot,
  assertWithinCap,
  parsePayoutQuote,
  PAYOUT_USDC_RAW,
  payoutCap,
} from '../payout-quote';
import {
  ExpiredPayoutNotProvenError,
  ExpiredPayoutUnconfirmedError,
  FeeBearingRewardMintError,
  InvalidAwardError,
  PayoutDeliveryMismatchError,
  PayoutFeeUnavailableError,
  PayoutQuoteExpiredError,
  PayoutQuoteUnavailableError,
  PayoutSignatureMismatchError,
  PayoutSimulationFailedError,
  RecipientOwnershipChangedError,
  TreasuryPolicyMismatchError,
  TreasuryShortfallError,
  TreasuryWalletChangedError,
  UnexpectedPayoutReceiptError,
  UnsupportedRewardMintError,
} from '../payout.errors';
import type { PayoutAward, SignedPayout } from './payout-award';

export type ReconcileOutcome =
  | 'pending'
  | { state: 'paid'; fee: number; rent: number }
  | { state: 'failed'; fee: number };

/** Pages of treasury history `proveExpiredAbsent` will read before giving up. */
const MAX_HISTORY_PAGES = 20;
const HISTORY_PAGE = 1000;

/**
 * Signs and reconciles payouts from the dedicated treasury wallet. Every
 * check that guards a signature runs right before it: recipient ownership,
 * the pinned Privy wallet and policy, the mint, the quote and its sanity cap,
 * balances and a simulation. Signed bytes are returned for the caller to
 * store before anything is broadcast.
 */
export class Treasury {
  private readonly source: PublicKey;

  constructor(
    private readonly settings: TreasurySettings,
    private readonly rpc: Connection,
    private readonly privy: PrivyClient,
    private readonly identity: Pick<PrivyWalletAuth, 'getNotificationIdentity'>,
    private readonly jupiter: Pick<JupiterClient, 'getQuote'>,
  ) {
    this.source = new PublicKey(settings.walletAddress);
  }

  /** `referencePriceUsd` is the median recent Oren fill price of the award's mint. */
  async prepare(
    award: PayoutAward,
    referencePriceUsd: string | null,
  ): Promise<SignedPayout> {
    assertFinancialExecutionEnabled();
    const recipient = new PublicKey(award.wallet);
    const mint = new PublicKey(award.mint);
    if (
      !award.allowedMints.includes(award.mint) ||
      recipient.equals(this.source)
    )
      throw new InvalidAwardError(
        `Award ${award.id} has an unapproved mint or recipient`,
      );
    const identity = await this.identity.getNotificationIdentity(
      award.userId,
      award.wallet,
    );
    if (identity.wallet !== award.wallet)
      throw new RecipientOwnershipChangedError(
        `Award ${award.id} wallet is no longer the account's`,
      );
    await this.verifySigner();

    const info = await this.rpc.getAccountInfo(mint, 'finalized');
    if (
      !info ||
      !(
        info.owner.equals(TOKEN_PROGRAM_ID) ||
        info.owner.equals(TOKEN_2022_PROGRAM_ID)
      )
    )
      throw new UnsupportedRewardMintError(
        `Unsupported stock mint ${award.mint}`,
      );
    const program = info.owner;
    const details = await getMint(this.rpc, mint, 'finalized', program);
    if (details.tlvData.length && getTransferFeeConfig(details))
      throw new FeeBearingRewardMintError(
        `Mint ${award.mint} charges transfer fees`,
      );

    const requestedAt = Date.now();
    const amount = await this.quotedAmount(award.mint);
    assertWithinCap(
      amount,
      payoutCap(
        referencePriceUsd,
        details.decimals,
        this.settings.maxQuotePremiumBps,
      ),
      award.mint,
    );

    const from = getAssociatedTokenAddressSync(
      mint,
      this.source,
      false,
      program,
    );
    const to = getAssociatedTokenAddressSync(mint, recipient, false, program);
    const [sourceAccount, destination] = await this.rpc.getMultipleAccountsInfo(
      [from, to],
      'finalized',
    );
    const available = sourceAccount
      ? asRawAmount(
          (await this.rpc.getTokenAccountBalance(from, 'finalized')).value
            .amount,
        )
      : 0n;
    if (available < amount)
      throw new TreasuryShortfallError(
        `Top up ${award.mint} by ${amount - available} base units`,
        award.mint,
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
    const fee = (
      await this.rpc.getFeeForMessage(tx.compileMessage(), 'finalized')
    ).value;
    if (fee === null)
      throw new PayoutFeeUnavailableError('Network fee unavailable');
    const rent = destination
      ? 0
      : await this.rpc.getMinimumBalanceForRentExemption(
          sourceAccount?.data.length ?? ACCOUNT_SIZE,
          'finalized',
        );
    const balance = await this.rpc.getBalance(this.source, 'finalized');
    if (balance < fee + rent)
      throw new TreasuryShortfallError(
        `Top up SOL by ${fee + rent - balance} lamports`,
        'SOL',
      );
    // Rejects transfer hooks and frozen accounts before signing.
    const { value: simulation } = await this.rpc.simulateTransaction(tx);
    if (simulation.err)
      throw new PayoutSimulationFailedError(
        `Transfer simulation failed for award ${award.id}`,
      );
    if (Date.now() - requestedAt > QUOTE_TTL_MS)
      throw new PayoutQuoteExpiredError('Quote expired before signing');

    const signed = await this.sign(tx);
    return {
      bytes: signed.serialize().toString('base64'),
      // sign() checked the signature is present.
      signature: bs58.encode(signed.signature!),
      amount: amount.toString(),
      decimals: details.decimals,
      slot: block.context.slot,
      height: block.value.lastValidBlockHeight,
    };
  }

  /**
   * Finalized receipt first. Without one, rebroadcast the exact signed bytes
   * while their blockhash is valid. After expiry a missing receipt cannot
   * tell a dropped transfer from an indexing gap, so the award stays bound to
   * this signature and the caller holds it as unconfirmed.
   */
  async reconcile(award: PayoutAward): Promise<ReconcileOutcome> {
    assertFinancialExecutionEnabled();
    const { signature, signedTx, rawAmount, expiryHeight } =
      boundAttempt(award);
    const receipt = await this.rpc.getParsedTransaction(signature, {
      commitment: 'finalized',
      maxSupportedTransactionVersion: 0,
    });
    if (receipt?.meta) {
      if (receipt.transaction.signatures[0] !== signature)
        throw new UnexpectedPayoutReceiptError(
          `Receipt for ${signature} names another transaction`,
        );
      if (receipt.meta.err) return { state: 'failed', fee: receipt.meta.fee };
      const delivered =
        tokenTotal(receipt.meta.postTokenBalances, award) -
        tokenTotal(receipt.meta.preTokenBalances, award);
      if (delivered !== rawAmount)
        throw new PayoutDeliveryMismatchError(
          `Transaction ${signature} delivered ${delivered}, expected ${rawAmount}`,
        );
      const fee = receipt.meta.fee;
      const rent =
        receipt.meta.preBalances[0] - receipt.meta.postBalances[0] - fee;
      return { state: 'paid', fee, rent };
    }
    const finalized = await this.rpc.getEpochInfo('finalized');
    if (finalized.blockHeight === undefined) return 'pending';
    if (finalized.blockHeight <= expiryHeight) {
      await this.rpc.sendRawTransaction(Buffer.from(signedTx, 'base64'), {
        maxRetries: 0,
      });
      return 'pending';
    }
    throw new ExpiredPayoutUnconfirmedError(signature);
  }

  /**
   * The evidence `retry-expired` needs before an expired attempt may be
   * replaced: the blockhash can no longer land, no node reports the
   * signature, and the treasury's finalized history is complete from before
   * the attempt was prepared to now without it. Throws when any part is
   * missing; the operator then waits or investigates by hand.
   */
  async proveExpiredAbsent(award: PayoutAward): Promise<void> {
    assertFinancialExecutionEnabled();
    const { signature, expiryHeight, preparedSlot } = boundAttempt(award);
    const notProven = (why: string) =>
      new ExpiredPayoutNotProvenError(`${signature}: ${why}`);
    const finalized = await this.rpc.getEpochInfo('finalized');
    if (
      finalized.blockHeight === undefined ||
      finalized.blockHeight <= expiryHeight
    )
      throw notProven('blockhash is still valid');
    const receipt = await this.rpc.getParsedTransaction(signature, {
      commitment: 'finalized',
      maxSupportedTransactionVersion: 0,
    });
    if (receipt) throw notProven('a finalized receipt exists');
    const status = await this.rpc.getSignatureStatuses([signature], {
      searchTransactionHistory: true,
    });
    if (status.value[0]) throw notProven('a node reports the signature');
    if ((await this.rpc.getFirstAvailableBlock()) > preparedSlot)
      throw notProven('history before the attempt is not available');

    let before: string | undefined;
    for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
      const history = await this.rpc.getSignaturesForAddress(
        this.source,
        { limit: HISTORY_PAGE, before, minContextSlot: finalized.absoluteSlot },
        'finalized',
      );
      if (history.some((entry) => entry.signature === signature))
        throw notProven('the treasury history contains the signature');
      const oldest = history.at(-1);
      // A short page is the start of the wallet's history; an older entry covers the window.
      if (
        !oldest ||
        history.length < HISTORY_PAGE ||
        oldest.slot < preparedSlot
      )
        return;
      before = oldest.signature;
    }
    throw notProven('treasury history is too long to read in full');
  }

  /** The pinned Privy wallet, its single restricted signer and the exact reviewed policy. */
  private async verifySigner(): Promise<void> {
    const s = this.settings;
    const wallet = await this.privy.wallets().get(s.walletId);
    const signer = wallet.additional_signers?.[0];
    if (
      wallet.chain_type !== 'solana' ||
      wallet.address !== this.source.toBase58() ||
      wallet.owner_id !== s.ownerId ||
      wallet.owner_id === signer?.signer_id ||
      wallet.additional_signers?.length !== 1 ||
      signer?.signer_id !== s.signerId ||
      signer.override_policy_ids?.length !== 1 ||
      signer.override_policy_ids[0] !== s.policyId
    )
      throw new TreasuryWalletChangedError(
        'Treasury wallet, owner or signer changed',
      );
    const policy = await this.privy.policies().get(s.policyId);
    const digest = createHash('sha256')
      .update(JSON.stringify(normalizePolicySemantics(policy)))
      .digest('hex');
    if (
      policy.chain_type !== 'solana' ||
      !policy.owner_id ||
      policy.owner_id === signer.signer_id ||
      digest !== s.policySha256 ||
      !policy.rules.length ||
      policy.rules.some(
        (rule) =>
          rule.action === 'ALLOW' &&
          (rule.method !== 'signTransaction' || !rule.conditions.length),
      )
    )
      throw new TreasuryPolicyMismatchError(
        'Treasury policy differs from the reviewed policy',
      );
  }

  /** The exact output of a fresh $5 USDC purchase quote. */
  private async quotedAmount(mint: string): Promise<RawAmount> {
    let raw: unknown;
    try {
      raw = await this.jupiter.getQuote({
        inputMint: USDC_MINT,
        outputMint: mint,
        amount: PAYOUT_USDC_RAW.toString(),
        slippageBps: 50,
        lane: 'background',
      });
    } catch (error) {
      throw new PayoutQuoteUnavailableError(
        `Jupiter quote failed for ${mint} (${error instanceof Error ? error.name : 'unknown'})`,
      );
    }
    const quote = parsePayoutQuote(raw, mint);
    assertFreshQuoteSlot(
      quote.contextSlot,
      await this.rpc.getSlot('confirmed'),
    );
    return quote.amount;
  }

  private async sign(tx: Transaction): Promise<Transaction> {
    const result = await this.privy
      .wallets()
      .solana()
      .signTransaction(this.settings.walletId, {
        transaction: tx
          .serialize({ requireAllSignatures: false })
          .toString('base64'),
        authorization_context: {
          authorization_private_keys: [this.settings.authorizationKey],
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
      throw new PayoutSignatureMismatchError(
        'Privy returned a different or unsigned transaction',
      );
    return signed;
  }
}

/** The stored attempt of a signed award. The status constraint guarantees these columns. */
function boundAttempt(award: PayoutAward) {
  const { signature, signedTx, rawAmount, expiryHeight, preparedSlot } = award;
  if (
    !signature ||
    !signedTx ||
    rawAmount === null ||
    expiryHeight === null ||
    preparedSlot === null
  )
    throw new InvalidAwardError(`Award ${award.id} has no stored attempt`);
  return {
    signature,
    signedTx,
    rawAmount: asRawAmount(rawAmount),
    expiryHeight,
    preparedSlot,
  };
}

function tokenTotal(
  rows: TokenBalance[] | null | undefined,
  award: PayoutAward,
): bigint {
  return (rows ?? [])
    .filter((row) => row.owner === award.wallet && row.mint === award.mint)
    .reduce((sum, row) => sum + BigInt(row.uiTokenAmount.amount), 0n);
}
