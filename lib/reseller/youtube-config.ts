/**
 * The switch, the Google OAuth client and the token key of View Bonus v2 M3 (YouTube).
 *
 *  - The whole feature is OFF unless `RESELLER_YOUTUBE_API_ENABLED` is exactly `true`.
 *  - The OAuth client belongs to a SEPARATE Google Cloud project: the customer sign-in client
 *    (`GOOGLE_CLIENT_ID`, `lib/auth/auth-options.ts`) is refused here.
 *  - Refresh tokens are AES-256-GCM under `YOUTUBE_OAUTH_ENCRYPTION_KEY` (64 hex characters). The
 *    payment-details key is refused: money-service holds it and must not be able to open a token.
 *  - Fail closed: with the switch on and anything missing, nothing is encrypted, decrypted or sent.
 *    There is no development fallback key.
 *
 * Server only. Errors name variables, never values.
 */

import 'server-only';

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

export class YouTubeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YouTubeConfigError';
  }
}

export interface YouTubeOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

const KEY_PATTERN = /^[0-9a-fA-F]{64}$/;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 'v1';

export function isYouTubeApiEnabled(): boolean {
  return process.env['RESELLER_YOUTUBE_API_ENABLED'] === 'true';
}

const read = (name: string): string => process.env[name]?.trim() ?? '';

function required(name: string): string {
  const value = read(name);
  if (!value) throw new YouTubeConfigError(`${name} is not set`);
  return value;
}

function encryptionKey(): Buffer {
  const raw = required('YOUTUBE_OAUTH_ENCRYPTION_KEY');
  if (!KEY_PATTERN.test(raw)) {
    throw new YouTubeConfigError(
      'YOUTUBE_OAUTH_ENCRYPTION_KEY must be 64 hexadecimal characters (32 bytes)'
    );
  }
  if (
    raw.toLowerCase() === read('PAYMENT_DETAILS_ENCRYPTION_KEY').toLowerCase()
  ) {
    throw new YouTubeConfigError(
      'YOUTUBE_OAUTH_ENCRYPTION_KEY must not reuse PAYMENT_DETAILS_ENCRYPTION_KEY'
    );
  }
  return Buffer.from(raw, 'hex');
}

/** The complete configuration (client and key), or a refusal. */
export function youtubeOAuthConfig(): YouTubeOAuthConfig {
  const config = {
    clientId: required('YOUTUBE_OAUTH_CLIENT_ID'),
    clientSecret: required('YOUTUBE_OAUTH_CLIENT_SECRET'),
    redirectUri: required('YOUTUBE_OAUTH_REDIRECT_URI'),
  };
  if (
    config.clientId === read('GOOGLE_CLIENT_ID') ||
    config.clientSecret === read('GOOGLE_CLIENT_SECRET')
  ) {
    throw new YouTubeConfigError(
      'The YouTube OAuth client must not be the customer sign-in client'
    );
  }
  encryptionKey();
  return config;
}

/** Switched on AND completely configured: what the portal card and the routes need. */
export function isYouTubeApiUsable(): boolean {
  if (!isYouTubeApiEnabled()) return false;
  try {
    youtubeOAuthConfig();
    return true;
  } catch {
    console.error('[reseller-youtube] enabled but not completely configured');
    return false;
  }
}

/** `v1:<iv>:<tag>:<ciphertext>`, every part in hex. */
export function encryptYouTubeToken(plain: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [
    VERSION,
    iv.toString('hex'),
    cipher.getAuthTag().toString('hex'),
    body.toString('hex'),
  ].join(':');
}

export function decryptYouTubeToken(stored: string): string {
  const [version, iv, tag, body] = stored.split(':');
  if (version !== VERSION || !iv || !tag || !body) {
    throw new YouTubeConfigError('Unreadable YouTube token');
  }
  const authTag = Buffer.from(tag, 'hex');
  if (authTag.length !== TAG_BYTES) {
    throw new YouTubeConfigError('Unreadable YouTube token');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    Buffer.from(iv, 'hex')
  );
  decipher.setAuthTag(authTag);
  return Buffer.concat([
    decipher.update(Buffer.from(body, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}
