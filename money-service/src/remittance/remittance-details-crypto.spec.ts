import {
  decryptRemittanceDetails,
  encryptRemittanceDetails,
  REMITTANCE_DETAILS_KEY_ENV,
  RemittanceDetailsCryptoError,
  RemittanceDetailsKeyError,
} from './remittance-details-crypto';

const ORIGINAL = { ...process.env };
afterEach(() => {
  process.env = { ...ORIGINAL };
});

const KEY = 'a'.repeat(64);

describe('remittance details encryption', () => {
  beforeEach(() => {
    process.env[REMITTANCE_DETAILS_KEY_ENV] = KEY;
  });

  it('round-trips a value as v1:<iv>:<tag>:<ciphertext>, with a fresh IV each time', () => {
    const value = { account: '123-456-7890', holder: 'Somchai' };

    const blob = encryptRemittanceDetails(value);

    expect(blob).toMatch(/^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
    expect(blob).not.toContain('Somchai');
    expect(encryptRemittanceDetails(value)).not.toBe(blob);
    expect(decryptRemittanceDetails(blob)).toEqual(value);
  });

  it.each([
    ['a tampered ciphertext', (p: string[]) => [p[0], p[1], p[2], flip(p[3]!)]],
    ['a tampered tag', (p: string[]) => [p[0], p[1], flip(p[2]!), p[3]]],
    ['a short tag', (p: string[]) => [p[0], p[1], p[2]!.slice(2), p[3]]],
    ['another version', (p: string[]) => ['v2', p[1], p[2], p[3]]],
  ])('refuses %s', (_label, change) => {
    const parts = encryptRemittanceDetails('secret').split(':');

    expect(() => decryptRemittanceDetails(change(parts).join(':'))).toThrow(
      RemittanceDetailsCryptoError
    );
  });

  it('refuses the wrong key', () => {
    const blob = encryptRemittanceDetails('secret');
    process.env[REMITTANCE_DETAILS_KEY_ENV] = 'b'.repeat(64);

    expect(() => decryptRemittanceDetails(blob)).toThrow(
      RemittanceDetailsCryptoError
    );
  });

  it('refuses a malformed key', () => {
    process.env[REMITTANCE_DETAILS_KEY_ENV] = 'not-hex';

    expect(() => encryptRemittanceDetails('x')).toThrow(
      RemittanceDetailsKeyError
    );
  });

  it('throws in production without a key, and falls back to the test key elsewhere', () => {
    delete process.env[REMITTANCE_DETAILS_KEY_ENV];
    process.env['NODE_ENV'] = 'test';
    const blob = encryptRemittanceDetails('dev');
    expect(decryptRemittanceDetails(blob)).toBe('dev');

    process.env['NODE_ENV'] = 'production';
    expect(() => encryptRemittanceDetails('x')).toThrow(
      RemittanceDetailsKeyError
    );
    expect(() => decryptRemittanceDetails(blob)).toThrow(
      RemittanceDetailsKeyError
    );
  });
});

/** The same hex text with its first digit changed. */
function flip(hex: string): string {
  return (hex[0] === '0' ? '1' : '0') + hex.slice(1);
}
