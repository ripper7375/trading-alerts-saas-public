/**
 * The header the web app's service clients add to a signed-in call (order UB-6d2).
 * `operation-service` and `money-service` each read it with their own copy, and a contract test
 * holds the three together.
 *
 * @module lib/security/user-ban/web-call-mark
 */

import 'server-only';

import { createHmac, hkdfSync } from 'node:crypto';

export const WEB_CALL_HEADER = 'x-davintrade-web';

const KEY_LABEL = 'davintrade:web-call:v1';

/** The header for a call that carries `token`; none without a token or a secret. */
export function webCallHeaders(token: string | null): Record<string, string> {
  const secret = process.env['NEXTAUTH_SECRET'];
  if (!secret || !token) return {};
  const key = Buffer.from(hkdfSync('sha256', secret, '', KEY_LABEL, 32));
  return {
    [WEB_CALL_HEADER]: createHmac('sha256', key).update(token).digest('hex'),
  };
}

/** Sets the header on a request being sent, from the token it carries. */
export function setWebCallHeader(headers: Headers): void {
  headers.delete(WEB_CALL_HEADER);
  const [scheme, token] = (headers.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) return;
  for (const [name, value] of Object.entries(webCallHeaders(token))) {
    headers.set(name, value);
  }
}
