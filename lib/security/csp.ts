/**
 * CODE-11 (WS-18): the nonce-based Content-Security-Policy.
 *
 * Stage 2 (enforced): proxy.ts sends it as Content-Security-Policy on every
 * page it runs on. next.config.js keeps a static policy only where proxy.ts
 * sends none: /api/** and the paths its matcher skips. The two must stay the
 * same apart from `'unsafe-inline'` in script-src
 * (__tests__/lib/security/csp.test.ts fails if they drift).
 */

export const NONCE_HEADER = 'x-nonce';
export const CSP_HEADER = 'Content-Security-Policy';
export const CSP_REPORT_ONLY_HEADER = 'Content-Security-Policy-Report-Only';

/** A fresh value for every request: a nonce that repeats protects nothing. */
export function generateCspNonce(): string {
  return btoa(crypto.randomUUID());
}

/**
 * The exact origin the reseller portal PUTs screen recordings to (View Bonus v2 M2): the SDK signs
 * `<bucket>.<account>.r2.cloudflarestorage.com`. Never a wildcard, which would let injected script
 * send data to anybody's bucket. `null` when the variables are unset or would not be a plain host.
 * next.config.js has the same rule (__tests__/lib/security/csp.test.ts compares them).
 */
export function r2EvidenceOrigin(): string | null {
  return r2BucketOrigin(process.env['R2_RESELLER_BUCKET'] ?? '');
}

/**
 * The same for the payment proofs a customer PUTs from `/pay/local` (Remittance Agent M4b). Only
 * connect-src: a proof is opened in a new tab, never shown by a page.
 */
export function r2RemittanceOrigin(): string | null {
  return r2BucketOrigin(process.env['R2_REMITTANCE_BUCKET'] ?? '');
}

function r2BucketOrigin(bucket: string): string | null {
  const account = process.env['R2_ACCOUNT_ID'] ?? '';
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) return null;
  if (!/^[a-z0-9]{1,64}$/i.test(account)) return null;
  return `https://${bucket}.${account}.r2.cloudflarestorage.com`;
}

/**
 * A browser that knows 'strict-dynamic' runs a script only if it carries the
 * nonce or was inserted by a script that did, and ignores 'self' and the host
 * list in script-src; those stay for older browsers. style-src keeps
 * 'unsafe-inline' because a nonce cannot cover a style="" attribute.
 */
export function buildContentSecurityPolicy(
  nonce: string,
  { isProduction }: { isProduction: boolean }
): string {
  const uploadOrigins = [r2EvidenceOrigin(), r2RemittanceOrigin()]
    .filter((origin) => origin !== null)
    .map((origin) => ` ${origin}`)
    .join('');
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProduction ? '' : " 'unsafe-eval'"} https://js.stripe.com https://checkout.stripe.com https://s3.tradingview.com https://challenges.cloudflare.com https://connect.facebook.net`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.googleusercontent.com https://*.githubusercontent.com https://*.stripe.com https://*.public.blob.vercel-storage.com https://i.ytimg.com https://*.tradingview.com https://www.facebook.com",
    "font-src 'self' data:",
    `connect-src 'self' https://api.stripe.com https://checkout.stripe.com https://operation-service-production.up.railway.app wss://operation-service-production.up.railway.app${isProduction ? '' : ' http://localhost:3001 ws://localhost:3001'} https://chat-api.davintrade.app wss://chat-api.davintrade.app https://*.vercel-analytics.com https://*.tradingview.com https://www.facebook.com${uploadOrigins}`,
    "frame-src 'self' https://js.stripe.com https://checkout.stripe.com https://www.youtube-nocookie.com https://www.tradingview-widget.com https://*.tradingview.com https://challenges.cloudflare.com",
    "frame-ancestors 'self'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; ');
}
