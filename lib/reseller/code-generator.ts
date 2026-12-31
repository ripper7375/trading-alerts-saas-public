/**
 * Reseller pass codes: generation and input normalisation (Reseller M2, C-16).
 *
 * A code reads `DAVIN-<HANDLE>-<10 characters>`. The 10 characters come from a
 * 31-symbol alphabet with no look-alikes (no 0/O, 1/I/L) drawn with
 * `crypto.randomInt`, about 49.5 bits (31^10), so a code cannot be guessed and a
 * customer can read one aloud. The database holds the same shape in
 * `ResellerCode_format_chk` (`^DAVIN-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}$`);
 * `RESELLER_CODE_PATTERN` is that expression, and a test pins the two together.
 *
 * `normalizeResellerCode` is the only door a typed or pasted code goes through:
 * it undoes what keyboards, chat apps and PDFs do to a code (full-width letters,
 * zero-width characters, typographic dashes, spaces, lower case) and returns the
 * canonical text, or null when what is left is not a code. It never logs.
 *
 * No `server-only` import: the pure parts are shared with the dev seed script
 * and the unit tests.
 *
 * @module lib/reseller/code-generator
 */

import { randomInt } from 'crypto';

/** 31 symbols: the digits 2-9 and A-Z without I, L and O. */
export const RESELLER_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Characters after the handle. */
export const RESELLER_CODE_SUFFIX_LENGTH = 10;

/** Handles nobody may hold: they would read as the company or a test code. */
export const RESERVED_PARTNER_HANDLES: readonly string[] = [
  'DAVIN',
  'ADMIN',
  'TEST',
];

/** `ResellerProfile.partnerHandle`: 2-12 upper-case letters or digits. */
export const PARTNER_HANDLE_PATTERN = /^[A-Z0-9]{2,12}$/;

/** The same expression as `ResellerCode_format_chk` in the M1 migration. */
export const RESELLER_CODE_PATTERN =
  /^DAVIN-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}$/;

/** Longest raw input the normaliser looks at (a code is 29 characters at most). */
const MAX_RAW_LENGTH = 64;

/** True for a handle a code may carry. */
export function isValidPartnerHandle(handle: unknown): handle is string {
  return (
    typeof handle === 'string' &&
    PARTNER_HANDLE_PATTERN.test(handle) &&
    !RESERVED_PARTNER_HANDLES.includes(handle)
  );
}

/**
 * One new code for `handle`. `pick` is the random source (a test passes its own);
 * it returns an integer in `[0, max)`.
 *
 * @throws Error when `handle` is not a valid, unreserved partner handle.
 */
export function generateResellerCode(
  handle: string,
  pick: (max: number) => number = (max) => randomInt(max)
): string {
  if (!isValidPartnerHandle(handle)) {
    throw new Error('Invalid partner handle');
  }
  let suffix = '';
  for (let i = 0; i < RESELLER_CODE_SUFFIX_LENGTH; i += 1) {
    suffix += RESELLER_CODE_ALPHABET.charAt(
      pick(RESELLER_CODE_ALPHABET.length)
    );
  }
  return `DAVIN-${handle}-${suffix}`;
}

// Zero-width characters and the bidi marks a right-to-left chat app adds.
const INVISIBLE = /[\u00AD\u200B-\u200F\u2060\u2066-\u2069\uFEFF\s]/g;
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;

/**
 * What was typed or pasted, undone of what keyboards, chat apps and PDFs do to a
 * code: NFKC first (full-width letters and digits become ASCII), then every
 * whitespace and zero-width character goes, every Unicode dash becomes `-`, and
 * the rest is upper-cased. It does not say whether the text is a code; null only
 * for input that cannot be one (not a string, empty, or too long).
 *
 * Shared by the reseller codes (`DAVIN-`) and the free sample codes (`FREE-`).
 */
export function canonicalizeTypedCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  if (raw.length > MAX_RAW_LENGTH) return null;
  return raw
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(DASHES, '-')
    .toUpperCase();
}

/**
 * The canonical form of a typed or pasted code, or null when it is not a code:
 * `canonicalizeTypedCode`, and the result must match `RESELLER_CODE_PATTERN`.
 */
export function normalizeResellerCode(raw: unknown): string | null {
  const canonical = canonicalizeTypedCode(raw);
  return canonical !== null && RESELLER_CODE_PATTERN.test(canonical)
    ? canonical
    : null;
}

/** The code DavinTrade issues itself after an accepted appeal: never a paid or a free sample code. */
export const REPLACEMENT_CODE_PREFIX = 'DTR-';
const REPLACEMENT_CODE_PATTERN = new RegExp(
  `^${REPLACEMENT_CODE_PREFIX}[${RESELLER_CODE_ALPHABET}]{${RESELLER_CODE_SUFFIX_LENGTH}}$`
);

export function generateReplacementCode(
  pick: (max: number) => number = (max) => randomInt(max)
): string {
  let suffix = '';
  for (let i = 0; i < RESELLER_CODE_SUFFIX_LENGTH; i += 1) {
    suffix += RESELLER_CODE_ALPHABET.charAt(
      pick(RESELLER_CODE_ALPHABET.length)
    );
  }
  return `${REPLACEMENT_CODE_PREFIX}${suffix}`;
}

/** The canonical form of a typed or pasted DavinTrade code, or null. */
export function normalizeReplacementCode(raw: unknown): string | null {
  const canonical = canonicalizeTypedCode(raw);
  return canonical !== null && REPLACEMENT_CODE_PATTERN.test(canonical)
    ? canonical
    : null;
}
