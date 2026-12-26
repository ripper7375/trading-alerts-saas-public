/**
 * What a review comment or a reseller reply may contain, and how an author's name is shown.
 *
 * Contact details and links are not published: a customer's comment with them waits for the admin,
 * a reseller's reply with them is refused (D8). Pure functions, no I/O.
 *
 * @module lib/reseller/review-text
 */

import { splitGraphemes } from '@/lib/ads/guided-chat';

export const REVIEW_MAX_LENGTH = 500;

/** The only grounds to report or hide a review: there is none for "negative" (D12). */
export const REVIEW_REASONS = [
  'PERSONAL_DATA',
  'ABUSE',
  'OFF_TOPIC',
  'FAKE',
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

/** Bidi overrides and isolates, zero-width space, byte-order mark, and controls except newline. */
const INVISIBLE =
  /[\u202A-\u202E\u2066-\u2069\u200B\uFEFF\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g;

/** The text as it will be stored and shown, or null when nothing is left. */
export function cleanReviewText(raw: string): string | null {
  const text = raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(INVISIBLE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text === '' ? null : text;
}

/** First code point of each digit set that is mapped to ASCII: Thai, Lao, Arabic, Devanagari. */
const DIGIT_ZEROS = [0x0e50, 0x0ed0, 0x0660, 0x06f0, 0x0966];

function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    const zero = DIGIT_ZEROS.find((z) => code >= z && code <= z + 9);
    return zero === undefined ? digit : String(code - zero);
  });
}

const TOP_LEVEL_DOMAINS =
  'com|net|org|io|app|me|co|th|vn|id|info|xyz|link|ly|gg|shop|vip|top|online|site';

const CONTACT_PATTERNS: RegExp[] = [
  // e-mail address
  /[^\s@]+@[^\s@]+\.[^\s@]{2,}/,
  // link
  /https?:\/\/|www\./i,
  // bare domain
  new RegExp(`\\b[a-z0-9-]+\\.(?:${TOP_LEVEL_DOMAINS})\\b`, 'i'),
  // @handle
  /@[\p{L}\p{M}\p{N}._-]{2,}/u,
  // a chat app named together with an account
  /(?<![a-z])(?:line|telegram|whatsapp|zalo|messenger|wechat|viber|ไลน์)\s*(?:id(?![a-z])|ไอดี|[:=])\s*[:=]?\s*[^\s:=]/i,
  // a phone or account number: 9 or more digits
  /\d(?:[\s.\-()]*\d){8,}/,
];

export function hasContactDetails(text: string): boolean {
  const plain = asciiDigits(text.normalize('NFKC'));
  return CONTACT_PATTERNS.some((pattern) => pattern.test(plain));
}

/** Thai and Lao vowels written before their consonant. */
const LEADING_VOWEL = /^[\u0E40-\u0E44\u0EC0-\u0EC4]/;

/** `S***`, or null when the name is empty or could itself be an e-mail address or a number (D7). */
export function maskDisplayName(name: string | null): string | null {
  const clean = name === null ? null : cleanReviewText(name);
  if (clean === null || clean.includes('@')) return null;
  const digits = asciiDigits(clean.normalize('NFKC')).match(/\d/g);
  if (digits && digits.length >= 4) return null;

  const [first, second] = splitGraphemes(clean.split(/\s+/)[0]!);
  if (first === undefined) return null;
  return LEADING_VOWEL.test(first) && second !== undefined
    ? `${first}${second}***`
    : `${first}***`;
}
