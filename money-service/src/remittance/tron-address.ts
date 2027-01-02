/**
 * TRON address validation with the real Base58Check checksum, for the Remittance Agent domain.
 *
 * Deliberately its OWN copy: nothing in `remittance/` imports from `reseller/`. The web twin is
 * `lib/remittance/tron-address.ts` (pure SHA-256, browser-safe); this one runs only on Node and uses
 * `createHash`. __tests__/lib/remittance/tron-address-parity.test.ts feeds both the same inputs.
 *
 * A TRON address decodes to exactly 25 bytes: the 0x41 mainnet version byte, 20 payload bytes and
 * the first 4 bytes of SHA256(SHA256(version + payload)).
 *
 * @module remittance/tron-address
 */

import { createHash } from 'crypto';

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const TRON_ADDRESS_VERSION_BYTE = 0x41;
const TRON_ADDRESS_DECODED_LENGTH = 25;

/** The cheap shape check (`T` + 33 Base58 characters); it says nothing about the checksum. */
export const TRON_ADDRESS_SHAPE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

const sha256 = (data: Uint8Array): Buffer =>
  createHash('sha256').update(data).digest();

/** Base58 text to bytes, or null when a character is outside the alphabet. */
export function decodeBase58(text: string): Buffer | null {
  const bytes: number[] = [];
  for (const char of text) {
    let carry = BASE58_ALPHABET.indexOf(char);
    if (carry < 0) return null;
    for (let i = 0; i < bytes.length; i += 1) {
      carry += (bytes[i] as number) * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  // each leading '1' is a leading zero byte
  for (let i = 0; i < text.length && text[i] === '1'; i += 1) bytes.push(0);
  return Buffer.from(bytes.reverse());
}

/**
 * True only for a TRON mainnet address whose Base58 text decodes to exactly 25 bytes, starts with
 * the 0x41 version byte and carries the right double-SHA-256 checksum. No trimming: callers trim.
 */
export function isValidTronAddress(value: unknown): value is string {
  if (typeof value !== 'string' || !TRON_ADDRESS_SHAPE.test(value)) {
    return false;
  }
  const bytes = decodeBase58(value);
  if (!bytes || bytes.length !== TRON_ADDRESS_DECODED_LENGTH) return false;
  if (bytes[0] !== TRON_ADDRESS_VERSION_BYTE) return false;
  const digest = sha256(sha256(bytes.subarray(0, 21)));
  return digest.subarray(0, 4).equals(bytes.subarray(21, 25));
}
