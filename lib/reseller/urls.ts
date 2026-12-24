/**
 * URL and CSV safety for the Reseller program (Milestone 3).
 *
 *  - `parseHttpsUrl`: a URL a person typed (channel link, draft link) must be `https:` with a real
 *    host; `javascript:`, `data:`, `http:`, `file:` and credentialed URLs are refused (C-11).
 *  - `buildUtmUrl` / `isDavintradeUtmUrl`: the Bio / Pinned tracking link points at
 *    davintrade.app only, so a typo or a tampered profile can never send a viewer elsewhere.
 *  - `parsePublishedPost`: the `publishedUrl` of a video must be a post on its platform's own host,
 *    and the post id is read from it so one post cannot be submitted twice.
 *  - `csvCell`: the existing spreadsheet-injection sanitizer of the transfer export, reused.
 */

import { cell } from '@/lib/transfer/admin';

/** The only host a Reseller tracking link may point at. */
export const UTM_HOST = 'davintrade.app';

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

/** Hosts a published post may live on (a leading `www.` is accepted on each). */
export const PUBLISHED_URL_HOSTS: Record<string, readonly string[]> = {
  TIKTOK: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
  INSTAGRAM_REELS: ['instagram.com'],
  FACEBOOK_REELS: [
    'facebook.com',
    'fb.watch',
    'm.facebook.com',
    'web.facebook.com',
  ],
  YOUTUBE_SHORTS: ['youtube.com', 'youtu.be', 'm.youtube.com'],
  X: ['x.com', 'twitter.com', 'mobile.twitter.com'],
};

const NUMERIC_ID = /^\d{1,30}$/;
const SHORTCODE = /^[A-Za-z0-9_-]{5,64}$/;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** The id of the post a URL points at, or null when the URL does not carry one. */
function postIdOf(platform: string, host: string, url: URL): string | null {
  const parts = url.pathname.split('/').filter(Boolean);
  /** The segment after the first `marker`, when it matches `pattern`. */
  const after = (marker: string, pattern: RegExp): string | null => {
    const at = parts.indexOf(marker);
    const next = at < 0 ? undefined : parts[at + 1];
    return next !== undefined && pattern.test(next) ? next : null;
  };
  const query = (name: string, pattern: RegExp): string | null => {
    const value = url.searchParams.get(name);
    return value !== null && pattern.test(value) ? value : null;
  };

  switch (platform) {
    case 'TIKTOK':
      // `/@handle/video/<id>`; the short links (vm., vt., /t/) hide the id
      return host === 'tiktok.com' ? after('video', NUMERIC_ID) : null;
    case 'INSTAGRAM_REELS':
      // `/share/...` links carry a share code, not the post's own shortcode
      if (parts[0] === 'share') return null;
      return (
        after('reel', SHORTCODE) ??
        after('reels', SHORTCODE) ??
        after('p', SHORTCODE)
      );
    case 'FACEBOOK_REELS': {
      if (host === 'fb.watch' || parts[0] === 'share') return null;
      if (parts[0] === 'watch' || parts[0] === 'video.php') {
        return query('v', NUMERIC_ID);
      }
      // `/reel/<id>` or `/<page>/videos/[<slug>/]<id>`
      if (parts.includes('videos')) {
        const last = parts[parts.length - 1] ?? '';
        return NUMERIC_ID.test(last) ? last : null;
      }
      return after('reel', NUMERIC_ID);
    }
    case 'YOUTUBE_SHORTS':
      if (host === 'youtu.be') {
        const id = parts[0] ?? '';
        return YOUTUBE_ID.test(id) ? id : null;
      }
      if (parts[0] === 'watch') return query('v', YOUTUBE_ID);
      return (
        after('shorts', YOUTUBE_ID) ??
        after('live', YOUTUBE_ID) ??
        after('embed', YOUTUBE_ID)
      );
    case 'X':
      return after('status', NUMERIC_ID);
    default:
      return null;
  }
}

export type PublishedPost =
  | { ok: true; canonicalPostId: string }
  | { ok: false; reason: 'HOST_NOT_ALLOWED' | 'NO_POST_ID' };

/**
 * Checks a `publishedUrl` against its video's platform and reads the post id. A link whose id can
 * only be learned by following it (a short or share link) is refused rather than stored under
 * another spelling: otherwise the same post could be submitted twice.
 */
export function parsePublishedPost(
  platform: string,
  raw: string
): PublishedPost {
  const parsed = parseHttpsUrl(raw);
  if (!parsed) return { ok: false, reason: 'HOST_NOT_ALLOWED' };
  const url = new URL(parsed);
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (!PUBLISHED_URL_HOSTS[platform]?.includes(host)) {
    return { ok: false, reason: 'HOST_NOT_ALLOWED' };
  }
  const canonicalPostId = postIdOf(platform, host, url);
  return canonicalPostId === null
    ? { ok: false, reason: 'NO_POST_ID' }
    : { ok: true, canonicalPostId };
}

/** The Bio link of a reseller: `https://davintrade.app/?utm_source=<handle>...` (Clause 6.1). */
export function buildUtmUrl(partnerHandle: string): string {
  const url = new URL(`https://${UTM_HOST}/`);
  url.searchParams.set('utm_source', partnerHandle.toLowerCase());
  url.searchParams.set('utm_medium', 'reseller');
  url.searchParams.set('utm_campaign', 'bio');
  return url.toString();
}

/** True only for an `https:` URL on davintrade.app itself (no sub-domain trick, no userinfo). */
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
