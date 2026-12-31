/**
 * The `Domain` of the cookies that must reach both `davintrade.app` and `www.davintrade.app`
 * (`lib/auth/auth-options.ts` tells why). Only the real production deployment has one.
 *
 * @module lib/auth/cookie-domain
 */
export function sessionCookieDomain(): string | undefined {
  return process.env['VERCEL_ENV'] === 'production'
    ? '.davintrade.app'
    : undefined;
}
