/**
 * A keyed hash of an external identity (WP-B1).
 *
 * `VerifiedIdentity` stores this and never the provider's subject. HMAC-SHA256
 * under a server-side key (`TRIAL_IDENTITY_HMAC_KEY`) means the table cannot be
 * turned back into a list of LINE accounts without the key, and the same
 * subject always gives the same hash, which is what makes the column unique.
 *
 * Server only (Node `crypto`).
 *
 * @module lib/trial/identity-hash
 */

import { createHmac } from 'crypto';

/** Shorter keys are refused: a short key makes the hash guessable offline. */
const MIN_KEY_LENGTH = 32;

/**
 * `LINE`: the subject of a verified LINE ID token. `SAMPLE_EMAIL`: the canonical
 * e-mail of an account that redeemed a free sample code (it outlives the account,
 * so deleting and signing up again does not earn a second sample).
 */
export type IdentityProvider = 'LINE' | 'SAMPLE_EMAIL';

/**
 * Lower-case hex HMAC-SHA256 of `provider:subject`. The provider is part of the
 * input, so two providers can never collide on the same subject string.
 */
export function hashIdentity(
  provider: IdentityProvider,
  subject: string,
  key: string | undefined
): string {
  if (subject.trim() === '') {
    throw new Error('hashIdentity: the identity subject is empty');
  }
  if (!key || key.length < MIN_KEY_LENGTH) {
    throw new Error(
      `hashIdentity: the HMAC key is missing or shorter than ${MIN_KEY_LENGTH} characters`
    );
  }
  return createHmac('sha256', key)
    .update(`${provider}:${subject}`)
    .digest('hex');
}
