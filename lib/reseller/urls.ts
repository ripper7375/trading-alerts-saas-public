/**
 * URL and CSV safety for the Reseller program (Milestone 3).
 *
 *  - `parseHttpsUrl`: a URL a person typed (channel link, draft link) must be `https:` with a real
 *    host; `javascript:`, `data:`, `http:`, `file:` and credentialed URLs are refused (C-11).
 *  - `buildUtmUrl` / `isDavintradeUtmUrl`: the Bio / Pinned tracking link points at
 *    davintrade.com only, so a typo or a tampered profile can never send a viewer elsewhere.
 *  - `csvCell`: the existing spreadsheet-injection sanitizer of the transfer export, reused.
 */

import { cell } from '@/lib/transfer/admin';

/** The only host a Reseller tracking link may point at. */
export const UTM_HOST = 'davintrade.com';

const MAX_URL_LENGTH = 2048;

/** A normalized absolute `https:` URL, or null for anything else. */
export function parseHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text.length === 0 || text.length > MAX_URL_LENGTH) return null;
  // control characters and whitespace inside a URL are never legitimate
  if (/[\u0000- \u007f]/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.hostname === '' || !url.hostname.includes('.')) return null;
  return url.toString();
}

/** The Bio link of a reseller: `https://davintrade.com/?utm_source=<handle>...` (Clause 6.1). */
export function buildUtmUrl(partnerHandle: string): string {
  const url = new URL(`https://${UTM_HOST}/`);
  url.searchParams.set('utm_source', partnerHandle.toLowerCase());
  url.searchParams.set('utm_medium', 'reseller');
  url.searchParams.set('utm_campaign', 'bio');
  return url.toString();
}

/** True only for an `https:` URL on davintrade.com itself (no sub-domain trick, no userinfo). */
export function isDavintradeUtmUrl(raw: unknown): boolean {
  const parsed = parseHttpsUrl(raw);
  if (!parsed) return false;
  const host = new URL(parsed).hostname.toLowerCase();
  return host === UTM_HOST || host === `www.${UTM_HOST}`;
}

/** One CSV field: RFC 4180 quoting and a leading `= + - @ tab CR` defused (lib/transfer/admin.ts). */
export function csvCell(value: unknown): string {
  return cell(value);
}

/** A whole CSV document (CRLF rows, trailing CRLF) from a header and rows of raw values. */
export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = rows.map((row) => row.map(csvCell).join(','));
  return [header.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n';
}
