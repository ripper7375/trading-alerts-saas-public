/**
 * @jest-environment node
 */

/**
 * TRON address validation with the real Base58Check checksum (reseller hardening, 2026-12-21).
 * The shape regex alone accepted any `T` + 33 Base58 characters, so a one-character typo in a
 * payout wallet went through and the USDT would have been lost.
 */

import { createHash, randomBytes } from 'crypto';

import { isValidTronAddress as moneyServiceIsValid } from '../../../money-service/src/reseller/tron-address';
import { TRON_ADDRESS_PATTERN, tronAddressSchema } from '@/lib/reseller/usdt';
import {
  decodeBase58,
  isValidTronAddress,
  sha256,
} from '@/lib/reseller/tron-address';

import { encodeBase58Check, makeTronAddress } from '../../helpers/tron-address';

/** The public USDT (TRC-20) contract on TRON mainnet. */
const KNOWN_VALID = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
/** Other public mainnet addresses already used as fixtures in this repository. */
const OTHER_VALID = [
  'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj',
  'TVj7RNVHy6thbM7BWdSe9G6gXwKhjhdNZS',
];

/** Same length, same alphabet, one character different. */
function withTypo(address: string, index: number): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const current = address[index]!;
  const replacement = alphabet[(alphabet.indexOf(current) + 1) % 58]!;
  return address.slice(0, index) + replacement + address.slice(index + 1);
}

describe('isValidTronAddress', () => {
  it.each([KNOWN_VALID, ...OTHER_VALID])('accepts the real address %s', (a) => {
    expect(isValidTronAddress(a)).toBe(true);
  });

  it('accepts addresses built with a real Base58Check encoder', () => {
    for (let seed = 0; seed < 50; seed += 1) {
      const address = makeTronAddress(seed);
      expect(address).toMatch(/^T[1-9A-HJ-NP-Za-km-z]{33}$/);
      expect(isValidTronAddress(address)).toBe(true);
    }
  });

  it('refuses a same-length T... address with a one-character typo, wherever the typo is', () => {
    // every position after the leading T, so the typo can hit payload or checksum characters
    for (let index = 1; index < KNOWN_VALID.length; index += 1) {
      const typo = withTypo(KNOWN_VALID, index);
      expect(typo).toHaveLength(34);
      expect(typo).toMatch(/^T[1-9A-HJ-NP-Za-km-z]{33}$/); // it still passes the OLD shape check
      expect([index, isValidTronAddress(typo)]).toEqual([index, false]);
    }
  });

  it('refuses two swapped neighbouring characters', () => {
    const swapped = `${KNOWN_VALID.slice(0, 5)}${KNOWN_VALID[6]}${KNOWN_VALID[5]}${KNOWN_VALID.slice(7)}`;
    expect(swapped).not.toBe(KNOWN_VALID);
    expect(isValidTronAddress(swapped)).toBe(false);
  });

  it('refuses a version byte other than 0x41 even with a correct checksum', () => {
    const payload = createHash('sha256').update('x').digest().subarray(0, 20);
    for (const version of [0x00, 0x05, 0x40, 0x42, 0xa0]) {
      const address = encodeBase58Check(version, payload);
      expect(isValidTronAddress(address)).toBe(false);
    }
    // control: the same payload with 0x41 is fine
    expect(isValidTronAddress(encodeBase58Check(0x41, payload))).toBe(true);
  });

  it('refuses a decoded length other than 25 bytes even with a correct checksum', () => {
    for (const length of [19, 21, 32]) {
      const address = encodeBase58Check(0x41, randomBytes(length));
      expect(isValidTronAddress(address)).toBe(false);
    }
  });

  it.each([
    ['0 (zero)', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj60'],
    ['O (capital o)', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLjOt'],
    ['I (capital i)', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLjIt'],
    ['l (lower-case L)', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLjlt'],
  ])(
    'refuses a character outside the Base58 alphabet: %s',
    (_name, address) => {
      expect(address).toHaveLength(34);
      expect(decodeBase58(address)).toBeNull();
      expect(isValidTronAddress(address)).toBe(false);
    }
  );

  it.each([
    ['empty', ''],
    ['too short', KNOWN_VALID.slice(0, 33)],
    ['too long', `${KNOWN_VALID}t`],
    ['wrong first letter', `A${KNOWN_VALID.slice(1)}`],
    ['lower-case t', `t${KNOWN_VALID.slice(1)}`],
    ['surrounding space', ` ${KNOWN_VALID}`],
    ['trailing newline', `${KNOWN_VALID}\n`],
    ['a hex address', '0x41a614f803b6fd780986a42c78ec9c7f77e6ded13c'],
    ['a made-up shape-only string', `T${'a'.repeat(33)}`],
    ['the old made-up fixture', 'TCompanyReceivingWa11etTestxxxxxxx'],
  ])('refuses %s', (_name, value) => {
    expect(isValidTronAddress(value)).toBe(false);
  });

  it('refuses non-strings', () => {
    for (const value of [null, undefined, 42, {}, [], true]) {
      expect(isValidTronAddress(value)).toBe(false);
    }
  });
});

describe('sha256 (browser-safe, no node:crypto)', () => {
  it('matches crypto.createHash on the known vectors and on random inputs of every padding length', () => {
    expect(Buffer.from(sha256(new Uint8Array())).toString('hex')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
    expect(Buffer.from(sha256(Buffer.from('abc'))).toString('hex')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    for (let length = 0; length <= 200; length += 1) {
      const data = randomBytes(length);
      expect(Buffer.from(sha256(data)).toString('hex')).toBe(
        createHash('sha256').update(data).digest('hex')
      );
    }
  });
});

describe('the monolith and money-service copies agree', () => {
  it('give the same answer on valid addresses, typos, prefixes and lengths', () => {
    const samples = [
      KNOWN_VALID,
      ...OTHER_VALID,
      ...Array.from({ length: 20 }, (_, i) => makeTronAddress(`p${i}`)),
      ...Array.from({ length: 33 }, (_, i) => withTypo(KNOWN_VALID, i + 1)),
      encodeBase58Check(0x42, randomBytes(20)),
      encodeBase58Check(0x41, randomBytes(19)),
      'T0000000000000000000000000000000000',
      '',
    ];
    for (const sample of samples) {
      expect([sample, moneyServiceIsValid(sample)]).toEqual([
        sample,
        isValidTronAddress(sample),
      ]);
    }
  });
});

describe('the callers of the old regex now enforce the checksum', () => {
  it('TRON_ADDRESS_PATTERN.test keeps its call shape and checks the checksum', () => {
    expect(TRON_ADDRESS_PATTERN.test(KNOWN_VALID)).toBe(true);
    expect(TRON_ADDRESS_PATTERN.test(withTypo(KNOWN_VALID, 20))).toBe(false);
    expect(TRON_ADDRESS_PATTERN.test(`T${'a'.repeat(33)}`)).toBe(false);
  });

  it('tronAddressSchema trims, accepts a valid address and refuses a typo with a readable message', () => {
    expect(tronAddressSchema.parse(`  ${KNOWN_VALID}  `)).toBe(KNOWN_VALID);
    const result = tronAddressSchema.safeParse(withTypo(KNOWN_VALID, 20));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toMatch(/checksum/);
    }
  });
});
