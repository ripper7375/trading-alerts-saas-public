/**
 * Which paths change how the consent banner behaves (order TA-T2) and where the Pixel may report
 * (TA-T3). Pure; a country prefix (`/th/...`) is ignored, as `proxy.ts` ignores it.
 */
import { isSupportedCountryPrefix } from '@/lib/i18n/locale-resolver';

export function withoutCountryPrefix(pathname: string): string {
  const segments = pathname.split('/').filter(Boolean);
  if (isSupportedCountryPrefix(segments[0]?.toLowerCase())) segments.shift();
  return `/${segments.join('/')}`;
}

function isAtOrBelow(pathname: string, root: string): boolean {
  const path = withoutCountryPrefix(pathname);
  return path === root || path.startsWith(`${root}/`);
}

/** The admin panel: no banner and no analytics. */
export function isAdminPath(pathname: string): boolean {
  return isAtOrBelow(pathname, '/admin');
}

/** Pages that read a token or an address, and the account and admin pages. */
const PIXEL_FREE_ROOTS = [
  '/admin',
  '/verify-email',
  '/reset-password',
  '/forgot-password',
  '/verify-2fa',
  // Carries nothing in its address, but being there says the visitor's account is suspended.
  '/account-suspended',
  '/settings/account',
  // WP-B1b: LINE returns here with `code` and `state` in the URL.
  '/api/trial',
  // View Bonus v2 M3: Google returns to the YouTube callback with `code` and `state` in the URL.
  '/api/reseller/integrations',
  // WP-B2: the transfer order page carries an order reference (a payment identifier) in its path.
  '/checkout/transfer',
  // Remittance Agent M4b: the local payment page shows an order and the account to pay into; the
  // agent area carries order references in its paths.
  '/pay/local',
  '/remittance',
  // The private offer page carries the offer's id (a one-person link) in its path.
  '/offers',
  // The reseller pass page is opened from a link or QR code that can carry the pass code.
  '/redeem',
  // M6d: a buyer checks a seller's handle here (`?q=`); what they look up stays with us.
  '/reseller/directory',
];

/** Query parameters of this app that carry a secret, an account or a payment. */
const SENSITIVE_PARAM =
  /^(token|code|state|email|password|secret|signature|otp|key|session_?id|payment_?id|transaction_?id|user_?id|signup_ref)$/i;

/**
 * Whether Meta may be told this address: the Pixel sends the full URL (and the referrer) with every
 * event. Unknown parameters pass, so an ad's own tags never silence a landing page.
 */
export function isPixelSafeUrl(pathname: string, search = ''): boolean {
  if (PIXEL_FREE_ROOTS.some((root) => isAtOrBelow(pathname, root))) {
    return false;
  }
  return Array.from(new URLSearchParams(search)).every(
    ([name, value]) =>
      !SENSITIVE_PARAM.test(name) && !/@|token=|code=/i.test(value)
  );
}

/** The ad landing route and its quota page: the banner waits for the preview. */
export function isTerminalAdsPath(pathname: string): boolean {
  return isAtOrBelow(pathname, '/terminal-ads');
}
