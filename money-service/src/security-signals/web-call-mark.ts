/**
 * Reads the header the web app's service clients add (order UB-6d2). This service's copy: the web
 * app makes it in `lib/security/user-ban/web-call-mark.ts`, and a contract test holds the copies
 * together.
 */

import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

export const WEB_CALL_HEADER = 'x-davintrade-web';

const KEY_LABEL = 'davintrade:web-call:v1';

export function isWebCall(headers: IncomingHttpHeaders): boolean {
  const secret = process.env['NEXTAUTH_SECRET'];
  const { authorization } = headers;
  const sent = headers[WEB_CALL_HEADER];
  if (!secret || typeof authorization !== 'string') return false;
  if (typeof sent !== 'string') return false;
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) return false;

  const key = Buffer.from(hkdfSync('sha256', secret, '', KEY_LABEL, 32));
  const expected = Buffer.from(
    createHmac('sha256', key).update(token).digest('hex')
  );
  const given = Buffer.from(sent);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
