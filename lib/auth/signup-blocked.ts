/**
 * What a refused sign-up says (order UB-5b), for the sign-up and sign-in pages and the OAuth
 * callback. Safe for Client Components. It names support and a reference, never why.
 *
 * @module lib/auth/signup-blocked
 */

/** The code operation-service and the OAuth callback answer with. */
export const SIGNUP_BLOCKED_CODE = 'SIGNUP_BLOCKED';

const SUPPORT_EMAIL = 'support@davintrade.app';

const REFERENCE = /^SB-[0-9A-HJKMNP-TV-Z]{6}$/;

/**
 * The query parameter of the reference on `/login`. `lib/consent/paths.ts` keeps an address that
 * has it from the Meta Pixel.
 */
export const SIGNUP_REFERENCE_PARAM = 'signup_ref';

/** The reference if it has the shape of one: it can come from the address bar. */
export function signupReference(value: unknown): string | null {
  return typeof value === 'string' && REFERENCE.test(value) ? value : null;
}

export function signupBlockedMessage(
  t: (key: string, fallback?: string) => string,
  reference: string
): string {
  return t(
    'auth.signup.blocked',
    'We could not create your account. Please contact support at {email} and quote the reference {reference}.'
  )
    .replace('{email}', SUPPORT_EMAIL)
    .replace('{reference}', reference);
}
