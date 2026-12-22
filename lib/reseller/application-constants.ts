/**
 * Constants shared by the reseller forms (browser) and the server schemas. This module imports
 * NOTHING: the schema modules pull server code in (`urls` -> `lib/transfer/admin` -> Prisma, R2),
 * so a client component must take its lists from here.
 *
 * `admin-schemas.ts` re-exports the first three; `application-schemas.ts` the rest.
 *
 * @module lib/reseller/application-constants
 */

export const PRIMARY_PLATFORMS = [
  'TIKTOK',
  'INSTAGRAM_REELS',
  'FACEBOOK_REELS',
  'YOUTUBE_SHORTS',
  'X',
] as const;
export const MESSAGING_CHANNELS = [
  'LINE',
  'TELEGRAM',
  'WHATSAPP',
  'ZALO',
  'MESSENGER',
] as const;
/** Manual payout and remittance rails (`STRIPE_CHECKOUT` is a card-only settlement method). */
export const PAYOUT_METHODS = ['SKRILL', 'WISE', 'USDT_TRC20'] as const;

export const APPLICATION_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
] as const;
export const OPEN_APPLICATION_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'] as const;

export const PHONE_VERIFICATION_METHODS = [
  'WHATSAPP_CODE',
  'LINE_CODE',
  'ZALO_CODE',
  'TELEGRAM_CODE',
  'MESSENGER_CODE',
  'VOICE_CALL',
  'VIDEO_KYC',
  'MANUAL_BILL',
  'SMS_OTP',
] as const;

export const DOCUMENT_KINDS = ['id', 'bank', 'poa'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
export const MAX_SOCIAL_URLS = 5;
