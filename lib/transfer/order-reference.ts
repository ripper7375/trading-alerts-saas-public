/**
 * The reference of a transfer order (WP-B2): `DT` + ten characters from an
 * alphabet with no 0/O and no 1/I/L, so a customer can read it back over the
 * phone. About 50 bits: unguessable, and unique in practice (the column is
 * unique, and a collision is retried by the caller).
 *
 * @module lib/transfer/order-reference
 */

import { randomInt } from 'crypto';

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LENGTH = 10;
const PATTERN = new RegExp(`^DT[${ALPHABET}]{${LENGTH}}$`);

export function newOrderReference(): string {
  let out = 'DT';
  for (let i = 0; i < LENGTH; i++) {
    out += ALPHABET[randomInt(ALPHABET.length)];
  }
  return out;
}

export function isOrderReference(value: unknown): value is string {
  return typeof value === 'string' && PATTERN.test(value);
}
