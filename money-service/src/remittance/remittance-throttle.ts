/**
 * Rate limits of the remittance routes count per account, not per address: the web app calls this
 * service from addresses many customers share. Only a token that verifies names an account; anything
 * else is counted by address, so a made-up token gets no fresh bucket.
 *
 * @module remittance/remittance-throttle
 */

import type { ThrottlerGetTrackerFunction } from '@nestjs/throttler';

import { decodeNextAuthToken } from '../auth/next-auth-jwt.util';

export const userIdTracker: ThrottlerGetTrackerFunction = async (req) => {
  const header: unknown = (req['headers'] as Record<string, unknown>)?.[
    'authorization'
  ];
  const [scheme, token] =
    typeof header === 'string' ? header.split(' ') : ([] as string[]);
  const secret = process.env['NEXTAUTH_SECRET'];
  if (scheme === 'Bearer' && token && secret) {
    try {
      const claims = await decodeNextAuthToken(token, secret);
      if (claims.id) return `user:${claims.id}`;
    } catch {
      // Not a token of ours: counted by address.
    }
  }
  return `ip:${String(req['ip'])}`;
};
