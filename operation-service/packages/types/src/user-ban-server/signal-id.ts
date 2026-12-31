/**
 * The id of a signal: a ULID, so a redelivered signal is stored once and ids sort by time. Node
 * only: it uses `node:crypto`.
 */

// TypeScript 6 includes no @types package on its own: this subpath needs Node's types.
/// <reference types="node" />

import { randomBytes } from 'node:crypto';

/** Crockford base 32. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function encode(value: bigint, length: number): string {
  let rest = value;
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out = ALPHABET[Number(rest & 31n)]! + out;
    rest >>= 5n;
  }
  return out;
}

/** 10 characters of milliseconds followed by 16 random ones. */
export function newUbSignalId(nowMs: number = Date.now()): string {
  const random = BigInt(`0x${randomBytes(10).toString('hex')}`);
  return encode(BigInt(nowMs), 10) + encode(random, 16);
}
