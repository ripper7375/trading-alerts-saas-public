/**
 * Field-level encryption of the Remittance Agent's personal data: KYC details, rail account
 * numbers and withdrawal destinations (Milestone 3).
 *
 * Same construction as `common/payment-details-crypto.ts`, with its OWN key:
 *
 *     v1:<iv>:<tag>:<ciphertext>
 *
 * AES-256-GCM, every part in hex: a 12-byte IV, a 16-byte tag, the ciphertext of the JSON text of
 * the value. The key is `REMITTANCE_DETAILS_ENCRYPTION_KEY`: 32 random bytes as 64 hex characters
 * (`openssl rand -hex 32`). Never reuse another feature's key.
 *
 * Without the variable: outside production a fixed, PUBLIC test key is used (so local runs and
 * Jest work); in production every write and read throws. Unlike the affiliate columns there is no
 * plain column to fall back to: a value that cannot be opened is an error.
 *
 * Only money-service encrypts and decrypts these values.
 *
 * @module remittance/remittance-details-crypto
 */

import * as crypto from 'crypto';

export const REMITTANCE_DETAILS_KEY_ENV = 'REMITTANCE_DETAILS_ENCRYPTION_KEY';

const CIPHER_VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_PATTERN = /^[0-9a-fA-F]{64}$/;
const HEX_PATTERN = /^(?:[0-9a-fA-F]{2})+$/;

/**
 * TEST ONLY. Published in the repository on purpose: it is used only when no key is configured
 * AND `NODE_ENV` is not `production`. Anything it encrypts is, by definition, not protected.
 */
const PUBLIC_TEST_KEY = Buffer.from(
  'ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100',
  'hex'
);

/** The key is missing or malformed. Never carries the key. */
export class RemittanceDetailsKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemittanceDetailsKeyError';
  }
}

/** A stored value is not a ciphertext this key opens (malformed, tampered, wrong key). */
export class RemittanceDetailsCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemittanceDetailsCryptoError';
  }
}

function encryptionKey(): Buffer {
  const raw = process.env[REMITTANCE_DETAILS_KEY_ENV]?.trim();

  if (raw) {
    if (!KEY_PATTERN.test(raw)) {
      throw new RemittanceDetailsKeyError(
        `${REMITTANCE_DETAILS_KEY_ENV} must be 64 hexadecimal characters (32 bytes)`
      );
    }
    return Buffer.from(raw, 'hex');
  }

  if (process.env['NODE_ENV'] !== 'production') return PUBLIC_TEST_KEY;
  throw new RemittanceDetailsKeyError(
    `${REMITTANCE_DETAILS_KEY_ENV} is not set`
  );
}

/** Encrypts any JSON value. Throws `TypeError` for a value that has no JSON form. */
export function encryptRemittanceDetails(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) {
    throw new TypeError('remittance details must be a JSON value');
  }

  const key = encryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
    authTagLength: TAG_BYTES,
  });
  const ciphertext = Buffer.concat([
    cipher.update(json, 'utf8'),
    cipher.final(),
  ]);

  return [
    CIPHER_VERSION,
    iv.toString('hex'),
    cipher.getAuthTag().toString('hex'),
    ciphertext.toString('hex'),
  ].join(':');
}

/** Decrypts a value made by `encryptRemittanceDetails`. Throws instead of returning a guess. */
export function decryptRemittanceDetails(blob: string): unknown {
  const parts = blob.split(':');
  const [version, ivHex, tagHex, ctHex] = parts;

  if (
    parts.length !== 4 ||
    version !== CIPHER_VERSION ||
    !ivHex ||
    !tagHex ||
    !ctHex ||
    ivHex.length !== IV_BYTES * 2 ||
    tagHex.length !== TAG_BYTES * 2 ||
    !HEX_PATTERN.test(ivHex) ||
    !HEX_PATTERN.test(tagHex) ||
    !HEX_PATTERN.test(ctHex)
  ) {
    throw new RemittanceDetailsCryptoError(
      'The stored remittance details are not in the v1 format'
    );
  }

  const key = encryptionKey();

  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex'),
      { authTagLength: TAG_BYTES }
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const json = Buffer.concat([
      decipher.update(Buffer.from(ctHex, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    return JSON.parse(json) as unknown;
  } catch {
    throw new RemittanceDetailsCryptoError(
      'The stored remittance details could not be authenticated'
    );
  }
}
