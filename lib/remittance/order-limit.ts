/**
 * Payment orders one address may open in an hour (design rev 5.3, section 3.3 step 2). The web
 * route counts by address; money-service counts by account. Fails closed: without the counter no
 * order is opened.
 *
 * @module lib/remittance/order-limit
 */

import 'server-only';

import { isIP } from 'node:net';

import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';

export const ORDER_ADDRESS_RATE_LIMIT: RateLimitConfig = {
  limit: 20,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:remittance-order-ip',
};

/** An IPv6 customer holds a whole /64, so the /64 is what is counted. */
export function rateLimitAddress(ip: string | null): string {
  if (!ip) return 'unknown';
  if (isIP(ip) !== 6) return ip;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1]!;

  const [head = '', tail] = ip.split('%')[0]!.split('::');
  const first = head === '' ? [] : head.split(':');
  const last = tail === undefined || tail === '' ? [] : tail.split(':');
  const groups =
    tail === undefined
      ? first
      : [...first, ...Array(8 - first.length - last.length).fill('0'), ...last];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}

export type OrderLimitVerdict = 'OK' | 'LIMITED' | 'UNAVAILABLE';

export async function checkOrderAddressLimit(
  ip: string | null
): Promise<OrderLimitVerdict> {
  try {
    const result = await checkRateLimit(
      rateLimitAddress(ip),
      ORDER_ADDRESS_RATE_LIMIT
    );
    return result.success ? 'OK' : 'LIMITED';
  } catch (error) {
    console.error('[remittance] order rate limit unavailable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return 'UNAVAILABLE';
  }
}
