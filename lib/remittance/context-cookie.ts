/**
 * What a visitor chose on `/pay/local`, kept while they sign in or register (Remittance Agent M4b,
 * design rev 5.3, section 3.3 step 2): the country and where they came from, nothing about them.
 * An `HttpOnly; SameSite=Lax` cookie for 30 minutes, because the email verification path of a new
 * registration drops `callbackUrl`.
 *
 * @module lib/remittance/context-cookie
 */

export const REMITTANCE_CTX_COOKIE = 'davin_remit_ctx';
export const REMITTANCE_CTX_MAX_AGE_SECONDS = 30 * 60;

export const ENTRY_SOURCES = ['FB', 'IG', 'X', 'TT', 'WEB', 'OTHER'] as const;
export type EntrySource = (typeof ENTRY_SOURCES)[number];

/** `?src=fb` and the like; anything else named is `OTHER`, nothing named is `null`. */
export function entrySourceFrom(value: unknown): EntrySource | null {
  if (typeof value !== 'string' || value === '') return null;
  const upper = value.toUpperCase();
  return (ENTRY_SOURCES as readonly string[]).includes(upper)
    ? (upper as EntrySource)
    : 'OTHER';
}

export function countryCodeFrom(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const upper = value.toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : null;
}

export interface RemittanceContext {
  country: string | null;
  src: EntrySource | null;
}

export function serializeRemittanceContext(context: RemittanceContext): string {
  return `${context.country ?? ''}.${context.src ?? ''}`;
}

/** `null` for a missing or unreadable cookie; each part is checked again. */
export function parseRemittanceContext(
  value: string | undefined
): RemittanceContext | null {
  if (!value) return null;
  const [country, src] = value.split('.');
  return {
    country: countryCodeFrom(country),
    src: entrySourceFrom(src),
  };
}
