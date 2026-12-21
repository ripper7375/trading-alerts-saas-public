/**
 * Builds TRON addresses for tests: a real Base58Check encoder, so a fixture is a VALID address
 * (correct 0x41 prefix and checksum) rather than a made-up `T...` string that only has the shape.
 * Uses Node's `createHash`; test code only.
 */

import { createHash } from 'crypto';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const sha256 = (data: Uint8Array): Buffer =>
  createHash('sha256').update(data).digest();

/** Base58 of raw bytes (leading zero bytes become leading '1's). */
export function encodeBase58(bytes: Uint8Array): string {
  let value = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
  let out = '';
  while (value > 0n) {
    out = ALPHABET[Number(value % 58n)]! + out;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

/** `Base58( version | payload | first 4 bytes of SHA256(SHA256(version | payload)) )`. */
export function encodeBase58Check(
  version: number,
  payload: Uint8Array
): string {
  const body = Buffer.concat([Buffer.from([version]), payload]);
  const checksum = sha256(sha256(body)).subarray(0, 4);
  return encodeBase58(Buffer.concat([body, checksum]));
}

/** A valid TRON mainnet address for a seed: the 20 payload bytes are derived from it. */
export function makeTronAddress(seed: string | number): string {
  const payload = sha256(Buffer.from(`tron-test-${seed}`)).subarray(0, 20);
  return encodeBase58Check(0x41, payload);
}
