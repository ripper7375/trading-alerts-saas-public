/**
 * @jest-environment node
 */

/**
 * The Remittance TRON address check exists twice (web: pure SHA-256; money-service: Node
 * `createHash`). Both must answer the same, and neither may import from the Reseller domain.
 */

import { createHash, randomBytes } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import {
  isValidTronAddress as webIsValid,
  sha256 as webSha256,
} from '@/lib/remittance/tron-address';
import { isValidTronAddress as serviceIsValid } from '../../../money-service/src/remittance/tron-address';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest();

/** A Base58Check address from a version byte and 20 random bytes; no real wallet. */
function address(version = 0x41): string {
  const body = Buffer.concat([Buffer.from([version]), randomBytes(20)]);
  const full = Buffer.concat([body, digest(digest(body)).subarray(0, 4)]);
  let value = BigInt(`0x${full.toString('hex')}`);
  let out = '';
  while (value > 0n) {
    out = ALPHABET[Number(value % 58n)] + out;
    value /= 58n;
  }
  return out;
}

const both = (value: unknown) => [webIsValid(value), serviceIsValid(value)];

describe('TRON address parity', () => {
  it('accepts every address with a right checksum', () => {
    for (let i = 0; i < 200; i += 1) {
      const value = address();
      expect([value, ...both(value)]).toEqual([value, true, true]);
    }
  });

  it('refuses a one-character typo in any position', () => {
    const value = address();
    for (let i = 1; i < value.length; i += 1) {
      const other = value[i] === '2' ? '3' : '2';
      const typo = value.slice(0, i) + other + value.slice(i + 1);
      expect([typo, ...both(typo)]).toEqual([typo, false, false]);
    }
  });

  it.each([
    ['', 'empty'],
    ['T', 'too short'],
    [`T${'1'.repeat(33)}`, 'zero bytes'],
    [`T${'0'.repeat(33)}`, 'outside the alphabet'],
    [` ${address()}`, 'padded'],
    [`${address()}x`, 'too long'],
    [address(0x42), 'another version byte'],
    [null, 'not a string'],
    [123, 'a number'],
  ])('both refuse %p (%s)', (value) => {
    expect(both(value)).toEqual([false, false]);
  });

  it('computes the same SHA-256 as Node', () => {
    for (const length of [0, 1, 55, 56, 64, 65, 200]) {
      const data = randomBytes(length);
      expect(Buffer.from(webSha256(data))).toEqual(digest(data));
    }
  });

  it('imports nothing from the Reseller domain', () => {
    for (const path of [
      'lib/remittance/tron-address.ts',
      'money-service/src/remittance/tron-address.ts',
    ]) {
      const source = readFileSync(
        resolve(__dirname, '..', '..', '..', path),
        'utf8'
      );
      expect(source).not.toMatch(/from\s+['"][^'"]*reseller/);
    }
  });
});
