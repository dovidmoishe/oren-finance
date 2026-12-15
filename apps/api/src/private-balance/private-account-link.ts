import { createPublicKey, verify } from 'node:crypto';
import bs58 from 'bs58';
import { z } from 'zod';

const PREFIX = 'Oren private account link\n';
/** Highest account index Gloam opens. */
const MAX_ACCOUNT_INDEX = 1_000_000;
const address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);

const linkMessageSchema = z
  .object({
    version: z.literal(1),
    appId: z.string().min(1),
    userId: z.string().min(1).max(256),
    wallet: address,
    privateAddress: address,
    accountIndex: z.number().int().min(0).max(MAX_ACCOUNT_INDEX),
    issuedAt: z.number().int(),
    validUntil: z.number().int(),
  })
  .strict();
export type PrivateAccountLink = z.infer<typeof linkMessageSchema>;

export const linkProofSchema = z
  .object({
    message: z.string().max(1024),
    signature: z.string().max(88),
  })
  .strict();
export type PrivateAccountLinkProof = z.infer<typeof linkProofSchema>;

export function privateAccountLinkMessage(value: PrivateAccountLink): string {
  return PREFIX + JSON.stringify(linkMessageSchema.parse(value));
}

function ed25519Key(base58Address: string) {
  const bytes = bs58.decode(base58Address);
  if (bytes.length !== 32) throw new Error('Not a Solana address');
  return createPublicKey({
    format: 'der',
    type: 'spki',
    key: Buffer.concat([
      Buffer.from('302a300506032b6570032100', 'hex'),
      Buffer.from(bytes),
    ]),
  });
}

/**
 * Checks that the private account itself signed a fresh statement naming this
 * user and wallet. The signer is the private account's own key, so only a
 * session that has that account open can link it, and a link cannot be
 * replayed for another user or wallet.
 */
export function verifyPrivateAccountLink(
  proof: PrivateAccountLinkProof,
  expected: { appId: string; userId: string; wallet: string },
  now = Date.now(),
): PrivateAccountLink {
  linkProofSchema.parse(proof);
  if (!proof.message.startsWith(PREFIX)) throw new Error('Wrong link domain');
  const value = linkMessageSchema.parse(
    JSON.parse(proof.message.slice(PREFIX.length)),
  );
  if (
    value.appId !== expected.appId ||
    value.userId !== expected.userId ||
    value.wallet !== expected.wallet ||
    value.privateAddress === value.wallet ||
    value.issuedAt > now + 5_000 ||
    value.validUntil <= now ||
    value.validUntil <= value.issuedAt ||
    value.validUntil - value.issuedAt > 300_000 ||
    proof.message !== privateAccountLinkMessage(value)
  )
    throw new Error('Link proof is expired or names a different account');
  const signature = Buffer.from(proof.signature, 'base64');
  if (
    signature.length !== 64 ||
    signature.toString('base64') !== proof.signature
  )
    throw new Error('Invalid link signature');
  if (
    !verify(
      null,
      Buffer.from(proof.message),
      ed25519Key(value.privateAddress),
      signature,
    )
  )
    throw new Error('Private account did not sign this link');
  return value;
}
