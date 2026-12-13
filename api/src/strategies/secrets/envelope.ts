import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  type CipherGCM,
  type DecipherGCM,
} from 'node:crypto';

/**
 * Envelope encryption for private strategy text (code and theses), as pure
 * functions with no I/O.
 *
 * Two layers:
 * - A keyring of master keys (KEKs) from config, each with an id. One is
 *   active and wraps new owner keys; older ones stay to unwrap until rewrapped.
 * - One data key (DEK) per owner and key version, stored only wrapped by a KEK
 *   (`strategy_owner_keys`). Each private field is sealed with its owner's DEK.
 *
 * Sealed values are text, so they live in the existing columns:
 *   oren:enc:v1:<owner key version>:<base64url(iv | ciphertext | tag)>
 * AES-256-GCM binds every value to its owner, field and key version through
 * the additional data, so a value copied to another account, another field or
 * relabelled to another key version fails to open instead of decrypting.
 */

export const SEALED_PREFIX = 'oren:enc:v1:';
/**
 * What an erased owner's leftover plaintext is overwritten with. It has the
 * sealed shape, so plaintext scans skip it and the versions trigger accepts
 * it, but it holds none of the text and names key version 0, which no owner
 * ever has: it can never open.
 */
export const ERASED_VALUE = `${SEALED_PREFIX}0:erased`;
const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** The private fields. Each is its own additional-data label. */
export type SecretField =
  | 'strategy.thesis'
  | 'strategy_version.source'
  | 'strategy_version.authoring_thesis'
  | 'strategy_draft.thesis';

export interface MasterKey {
  readonly id: string;
  readonly key: Buffer;
}

/** The master keys from config. `active` wraps new owner keys. */
export interface StrategyKeyring {
  readonly active: MasterKey;
  readonly keys: ReadonlyMap<string, MasterKey>;
}

/** A sealed value could not be opened: wrong owner or field, tampering, or a lost key. */
export class SealOpenError extends Error {
  override name = 'SealOpenError';
}

/** Text that is not a sealed value where one was expected. */
export class SealFormatError extends Error {
  override name = 'SealFormatError';
}

const KEY_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * Parses `id:base64key,id:base64key` (32-byte keys). The active id defaults to
 * the first. Messages name ids and positions, never key material.
 */
export function parseKeyring(
  raw: string,
  activeId: string | undefined,
): StrategyKeyring {
  const keys = new Map<string, MasterKey>();
  raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part, index) => {
      const colon = part.indexOf(':');
      const id = colon > 0 ? part.slice(0, colon) : '';
      if (!KEY_ID.test(id))
        throw new Error(
          `entry ${index + 1} needs an id of lowercase letters, digits, _ or - before ":"`,
        );
      if (keys.has(id)) throw new Error(`key id "${id}" is listed twice`);
      const key = Buffer.from(part.slice(colon + 1), 'base64');
      if (key.length !== KEY_BYTES)
        throw new Error(`key "${id}" must be ${KEY_BYTES} bytes of base64`);
      keys.set(id, { id, key });
    });
  const first = keys.values().next().value;
  if (!first) throw new Error('lists no keys');
  const active = activeId === undefined ? first : keys.get(activeId);
  if (!active) throw new Error(`active key "${activeId}" is not in the list`);
  return { active, keys };
}

const encrypt = (key: Buffer, plaintext: Buffer, aad: string): Buffer => {
  const iv = randomBytes(IV_BYTES);
  const cipher: CipherGCM = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]);
};

const decrypt = (key: Buffer, packed: Buffer, aad: string): Buffer => {
  if (packed.length < IV_BYTES + TAG_BYTES)
    throw new SealOpenError('sealed value is truncated');
  const iv = packed.subarray(0, IV_BYTES);
  const tag = packed.subarray(packed.length - TAG_BYTES);
  const body = packed.subarray(IV_BYTES, packed.length - TAG_BYTES);
  try {
    const decipher: DecipherGCM = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    // GCM reports every mismatch the same way; the caller logs which value.
    throw new SealOpenError('sealed value failed authentication');
  }
};

const wrapAad = (ownerId: string, version: number, kekId: string) =>
  `oren:strategy-owner-key:v1|${ownerId}|${version}|${kekId}`;

const fieldAad = (
  ownerId: string,
  field: SecretField,
  version: number,
  rowId: string,
) =>
  JSON.stringify(['oren:strategy-secret:v1', ownerId, field, version, rowId]);

/** A fresh random owner data key. */
export const newDataKey = (): Buffer => randomBytes(KEY_BYTES);

/** An owner's data key wrapped by a master key, as base64. */
export function wrapDataKey(
  kek: MasterKey,
  ownerId: string,
  version: number,
  dataKey: Buffer,
): string {
  return encrypt(kek.key, dataKey, wrapAad(ownerId, version, kek.id)).toString(
    'base64',
  );
}

export function unwrapDataKey(
  kek: MasterKey,
  ownerId: string,
  version: number,
  wrapped: string,
): Buffer {
  const key = decrypt(
    kek.key,
    Buffer.from(wrapped, 'base64'),
    wrapAad(ownerId, version, kek.id),
  );
  if (key.length !== KEY_BYTES)
    throw new SealOpenError('owner key has the wrong length');
  return key;
}

export const isSealed = (value: string): boolean =>
  value.startsWith(SEALED_PREFIX);

/** The owner key version a sealed value needs. */
export function sealedKeyVersion(value: string): number {
  const match = /^oren:enc:v1:(\d{1,9}):[A-Za-z0-9_-]+$/.exec(value);
  if (!match) throw new SealFormatError('not a sealed value');
  return Number(match[1]);
}

export function seal(
  dataKey: Buffer,
  ownerId: string,
  field: SecretField,
  version: number,
  plaintext: string,
  rowId: string,
): string {
  const packed = encrypt(
    dataKey,
    Buffer.from(plaintext, 'utf8'),
    fieldAad(ownerId, field, version, rowId),
  );
  return `${SEALED_PREFIX}${version}:${packed.toString('base64url')}`;
}

export function open(
  dataKey: Buffer,
  ownerId: string,
  field: SecretField,
  sealed: string,
  rowId: string,
): string {
  const version = sealedKeyVersion(sealed);
  const packed = Buffer.from(
    sealed.slice(sealed.lastIndexOf(':') + 1),
    'base64url',
  );
  return decrypt(
    dataKey,
    packed,
    fieldAad(ownerId, field, version, rowId),
  ).toString('utf8');
}
