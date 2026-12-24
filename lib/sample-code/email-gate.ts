/**
 * Which addresses may take a free sample. A sample is one per person, so an
 * address that stands for no lasting mailbox may not:
 *
 * - a `*.placeholder` address, which sign-in invents for an X account that gave
 *   no e-mail (`lib/auth/auth-options.ts`);
 * - a temporary ("disposable") mail service, which registration refuses but a
 *   Google or X sign-up never meets.
 *
 * Paid pass codes are not affected.
 *
 * @module lib/sample-code/email-gate
 */

import { isDisposableEmail } from '@/lib/auth/disposable-email';

/** The domain of the address invented for an X account without an e-mail. */
export const PLACEHOLDER_EMAIL_DOMAIN = 'twitter.placeholder';

export function isSampleEligibleEmail(email: string): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1) return false;

  let domain = email
    .slice(at + 1)
    .trim()
    .toLowerCase();
  while (domain.endsWith('.')) domain = domain.slice(0, -1);

  if (domain === '' || domain.endsWith('.placeholder')) return false;
  return !isDisposableEmail(email);
}
