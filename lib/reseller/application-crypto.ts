/**
 * Keyed hashes and small secrets of the reseller application (Milestone 6c).
 *
 * Duplicate screening never uses a bare SHA-256 of an identity or bank number: a 13-digit ID can
 * be brute-forced in minutes. It uses HMAC-SHA256 with `RESELLER_KYC_HMAC_KEY`, a server-side
 * pepper that is not stored in the database. There is no fallback key: without it (or with a short
 * one) a write is refused. Changing the key stops old hashes from matching.
 *
 * @module lib/reseller/application-crypto
 */

import 'server-only';

import { createHmac, randomInt } from 'crypto';

import { normalizeIdNumber } from '@/lib/reseller/application-scoring';
import { RESELLER_CODE_ALPHABET } from '@/lib/reseller/code-generator';

export const KYC_HMAC_KEY_ENV = 'RESELLER_KYC_HMAC_KEY';
export const KYC_HMAC_KEY_MIN_LENGTH = 32;

export class KycHmacKeyError extends Error {
  constructor() {
    super(
      `${KYC_HMAC_KEY_ENV} must be set (at least ${KYC_HMAC_KEY_MIN_LENGTH} characters)`
    );
    this.name = 'KycHmacKeyError';
  }
}

/** Throws unless a usable key is configured. */
export function requireKycHmacKey(): string {
  const key = process.env[KYC_HMAC_KEY_ENV]?.trim();
  if (!key || key.length < KYC_HMAC_KEY_MIN_LENGTH) throw new KycHmacKeyError();
  return key;
}

function hmac(value: string): string {
  return createHmac('sha256', requireKycHmacKey())
    .update(value, 'utf8')
    .digest('hex');
}

export function idNumberHmac(idNumber: string): string {
  return hmac(normalizeIdNumber(idNumber));
}

/** `country:bankName:digits`, so spacing, case and punctuation do not hide a duplicate. */
export function normalizeBankAccount(
  country: string,
  bankName: string,
  accountNumber: string
): string {
  const name = bankName
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const digits = accountNumber.normalize('NFKC').replace(/\D/g, '');
  return `${country.toUpperCase()}:${name}:${digits}`;
}

export function bankAccountHmac(
  country: string,
  bankName: string,
  accountNumber: string
): string {
  return hmac(normalizeBankAccount(country, bankName, accountNumber));
}

/** `DT-KYC-XXXX` from the reseller-code alphabet (no 0/O, 1/I/L), drawn with a CSPRNG. */
export function generatePhoneVerificationCode(
  pick: (max: number) => number = randomInt
): string {
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += RESELLER_CODE_ALPHABET[pick(RESELLER_CODE_ALPHABET.length)];
  }
  return `DT-KYC-${suffix}`;
}

/** `+66812345678` -> `+66•••••••78`. */
export function maskPhone(e164: string): string {
  return `${e164.slice(0, 3)}${'•'.repeat(Math.max(0, e164.length - 5))}${e164.slice(-2)}`;
}
