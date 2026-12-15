// Contract test: the hand-built vault instructions must match the program's
// IDL (program/idl/program.json, generated from the Rust source and checked
// for staleness in CI). Runs against the real Solana libraries so the checked
// bytes are the ones a wallet would sign.
jest.mock(
  'rpc-websockets',
  () => ({ CommonClient: class {}, WebSocket: class {} }),
  { virtual: true },
);
jest.mock('@solana/web3.js', () =>
  jest.requireActual<Record<string, unknown>>(
    '@solana/web3.js/lib/index.cjs.js',
  ),
);
// The package exports map hides lib/cjs, so load it by path.
jest.mock('@solana/spl-token', () =>
  jest.requireActual<Record<string, unknown>>(
    '../../node_modules/@solana/spl-token/lib/cjs/index.js',
  ),
);

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import { z } from 'zod';
import type { AppEnv } from '../config/env.schema';
import {
  discriminator,
  VaultTransactionBuilder,
} from './vault-transaction.builder';

const seedSchema = z.union([
  z.object({ kind: z.literal('const'), value: z.array(z.number()) }),
  z.object({ kind: z.literal('account'), path: z.string() }),
]);
const idlSchema = z.object({
  address: z.string(),
  instructions: z.array(
    z.object({
      name: z.string(),
      discriminator: z.array(z.number()).length(8),
      accounts: z.array(
        z.object({
          name: z.string(),
          writable: z.boolean().optional(),
          signer: z.boolean().optional(),
          address: z.string().optional(),
          pda: z.object({ seeds: z.array(seedSchema) }).optional(),
        }),
      ),
      args: z.array(z.object({ name: z.string(), type: z.string() })),
    }),
  ),
});
type IdlInstruction = z.infer<typeof idlSchema>['instructions'][number];

const idl = idlSchema.parse(
  JSON.parse(
    readFileSync(
      join(__dirname, '../../../../program/idl/program.json'),
      'utf8',
    ),
  ),
);

function idlInstruction(name: string): IdlInstruction {
  const instruction = idl.instructions.find((entry) => entry.name === name);
  if (!instruction) throw new Error(`IDL has no ${name} instruction`);
  return instruction;
}

/** Derive a PDA the way the IDL says the program does. */
function idlPda(
  instruction: IdlInstruction,
  account: string,
  addresses: Record<string, PublicKey>,
): PublicKey {
  const seeds = instruction.accounts.find((entry) => entry.name === account)
    ?.pda?.seeds;
  if (!seeds) throw new Error(`IDL account ${account} is not a PDA`);
  return PublicKey.findProgramAddressSync(
    seeds.map((seed) => {
      if (seed.kind === 'const') return Buffer.from(seed.value);
      const address = addresses[seed.path];
      if (!address) throw new Error(`No address for PDA seed ${seed.path}`);
      return address.toBuffer();
    }),
    new PublicKey(idl.address),
  )[0];
}

describe('vault instructions match the program IDL', () => {
  const programId = new PublicKey(idl.address);
  const wallet = Keypair.generate().publicKey;
  const mint = Keypair.generate().publicKey;
  const userTokenAccount = Keypair.generate().publicKey;
  const tokenProgram = TOKEN_2022_PROGRAM_ID;
  // The builder reads only VAULT_PROGRAM_ID from the environment.
  const env = {
    VAULT_PROGRAM_ID: programId.toBase58(),
  } satisfies Partial<AppEnv>;
  const connection: Pick<Connection, 'getLatestBlockhash'> = {
    getLatestBlockhash: () =>
      Promise.resolve({
        blockhash: Keypair.generate().publicKey.toBase58(),
        lastValidBlockHeight: 1,
      }),
  };
  // The builder calls only getLatestBlockhash on the connection.
  const builder = new VaultTransactionBuilder(
    env as AppEnv,
    connection as Connection,
  );

  function vaultInstruction(serialized: string): TransactionInstruction {
    const tx = Transaction.from(Buffer.from(serialized, 'base64'));
    const matches = tx.instructions.filter((ix) =>
      ix.programId.equals(programId),
    );
    expect(matches).toHaveLength(1);
    return matches[0];
  }

  /** Each IDL account, in order, resolved to the address the test expects. */
  function expectAccountsMatch(
    instruction: TransactionInstruction,
    spec: IdlInstruction,
    addresses: Record<string, PublicKey>,
  ) {
    expect(instruction.keys).toHaveLength(spec.accounts.length);
    // PDA seeds may name earlier accounts, such as the vault's lockbox.
    const resolved = { ...addresses };
    spec.accounts.forEach((account, index) => {
      const key = instruction.keys[index];
      const expected = account.address
        ? new PublicKey(account.address)
        : account.pda
          ? idlPda(spec, account.name, resolved)
          : resolved[account.name];
      if (!expected) throw new Error(`No address for account ${account.name}`);
      resolved[account.name] = expected;
      expect({ account: account.name, pubkey: key.pubkey.toBase58() }).toEqual({
        account: account.name,
        pubkey: expected.toBase58(),
      });
      expect({ account: account.name, signer: key.isSigner }).toEqual({
        account: account.name,
        signer: account.signer ?? false,
      });
      expect({ account: account.name, writable: key.isWritable }).toEqual({
        account: account.name,
        writable: account.writable ?? false,
      });
    });
  }

  it('uses the IDL discriminators', () => {
    for (const name of ['lock_tokens', 'top_up_vault', 'withdraw_tokens']) {
      expect([...discriminator(name)]).toEqual(
        idlInstruction(name).discriminator,
      );
    }
  });

  it('builds lock_tokens with the IDL account order, flags and args', async () => {
    const spec = idlInstruction('lock_tokens');
    expect(spec.args).toEqual([
      { name: 'amount', type: 'u64' },
      { name: 'unlock_time', type: 'i64' },
    ]);
    const unlockAt = new Date('2027-06-01T00:00:00.000Z');

    const built = await builder.buildLock({
      wallet: wallet.toBase58(),
      mint: mint.toBase58(),
      userTokenAccount: userTokenAccount.toBase58(),
      tokenProgramId: tokenProgram.toBase58(),
      amountRaw: 1_500_000n,
      unlockAt,
    });

    const instruction = vaultInstruction(built.transaction);
    expectAccountsMatch(instruction, spec, {
      user: wallet,
      token_mint: mint,
      user_token_account: userTokenAccount,
      token_program: tokenProgram,
    });
    expect(instruction.keys[5].pubkey.equals(SystemProgram.programId)).toBe(
      true,
    );
    expect([...instruction.data.subarray(0, 8)]).toEqual(spec.discriminator);
    expect(instruction.data).toHaveLength(8 + 8 + 8);
    expect(instruction.data.readBigUInt64LE(8)).toBe(1_500_000n);
    expect(instruction.data.readBigInt64LE(16)).toBe(
      BigInt(unlockAt.getTime() / 1000),
    );
    const lockbox = idlPda(spec, 'lockbox', { user: wallet, token_mint: mint });
    expect(built.lockAddress).toBe(lockbox.toBase58());
    expect(built.tokenVaultAddress).toBe(
      idlPda(spec, 'token_vault', { lockbox }).toBase58(),
    );
  });

  it('builds withdraw_tokens with the IDL account order and flags', async () => {
    const spec = idlInstruction('withdraw_tokens');
    expect(spec.args).toEqual([]);

    const built = await builder.buildUnlock({
      wallet: wallet.toBase58(),
      mint: mint.toBase58(),
      tokenProgramId: tokenProgram.toBase58(),
    });

    const instruction = vaultInstruction(built.transaction);
    const userAta = instruction.keys[2].pubkey;
    expectAccountsMatch(instruction, spec, {
      user: wallet,
      token_mint: mint,
      user_token_account: userAta,
      token_program: tokenProgram,
    });
    expect([...instruction.data]).toEqual(spec.discriminator);
  });

  // verifyVaultInstruction reads accounts by position.
  it('keeps the account positions that confirmation reads', () => {
    for (const name of ['lock_tokens', 'withdraw_tokens']) {
      const names = idlInstruction(name).accounts.map((entry) => entry.name);
      expect(names.slice(0, 5)).toEqual([
        'user',
        'token_mint',
        'user_token_account',
        'lockbox',
        'token_vault',
      ]);
    }
  });
});
