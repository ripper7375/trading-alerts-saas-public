/**
 * The country the server may rely on (WP-B1).
 *
 * Only `x-vercel-ip-country` counts: the hosting platform sets it on every
 * request and replaces any value a client sent. `cf-ipcountry` and
 * `x-country-code` are ordinary request headers a client can send, so they are
 * ignored here even though `lib/geo/detect-country.ts` reads them for locale
 * hints. Eligibility for the Thai trial and the bank transfer must not be
 * decided by anything a visitor can type.
 *
 * IP location can still be defeated by a VPN; the grant stores the country so
 * the admin can see what the server saw.
 *
 * @module lib/trial/trusted-country
 */

/** Anything with a `get`, so both `Headers` and Next's `ReadonlyHeaders` fit. */
export interface HeaderReader {
  get(name: string): string | null;
}

const PLATFORM_COUNTRY_HEADER = 'x-vercel-ip-country';

/**
 * The upper-case ISO 3166-1 alpha-2 country the platform reports, or null when
 * there is none or it is not a real country (`XX`, `T1` are Cloudflare's
 * "unknown" and "Tor" markers and mean no country).
 */
export function trustedCountry(
  headers: HeaderReader | null | undefined
): string | null {
  const raw = headers?.get(PLATFORM_COUNTRY_HEADER);
  if (!raw) return null;
  const country = raw.toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return null;
  if (country === 'XX') return null;
  return country;
}

/** True only when the platform says the request comes from Thailand. */
export function isThailand(headers: HeaderReader | null | undefined): boolean {
  return trustedCountry(headers) === 'TH';
}
