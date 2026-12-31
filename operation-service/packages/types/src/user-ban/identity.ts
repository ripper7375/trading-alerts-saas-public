/**
 * The text an identifier is hashed as, under the key ring's `id` key. Every writer and reader of a
 * stored identity hash uses these forms, or nothing would match: the sign-up and sign-in record, the
 * block list and the sign-up guard.
 */

export type IdentityValueKind = 'did' | 'fp' | 'ua' | 'ip' | 'email' | 'social';

/** The prefix keeps the hashes of one kind apart from those of every other. */
export function identityValue(kind: IdentityValueKind, value: string): string {
  return `${kind}:${value}`;
}

/**
 * One form of an address per mailbox: trimmed and lower-cased, without the `+tag`, and for Gmail
 * without dots and always `@gmail.com`. The same rule as the free sample's
 * `canonicalSampleEmail` (a test holds the two equal).
 */
export function canonicalEmail(email: string): string {
  const text = email.trim().toLowerCase();
  const at = text.lastIndexOf('@');
  if (at <= 0) return text;
  let local = text.slice(0, at);
  let domain = text.slice(at + 1);
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

/** The domains `canonicalEmail` folds into one mailbox. */
export const GMAIL_DOMAINS = ['gmail.com', 'googlemail.com'] as const;

/** An account at a social provider, named by the provider's own id for it. */
export function socialSubject(
  provider: string,
  providerAccountId: string
): string {
  return `${provider}:${providerAccountId}`;
}
