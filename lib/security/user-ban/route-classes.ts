/**
 * The class of every API route (design v1.2 §8.5, order UB-7c2), by where its address starts; the
 * longest entry wins. A test reads `app/api` and fails on a route that has no class, so a route
 * under a new address is listed here. Pure.
 *
 * @module lib/security/user-ban/route-classes
 */

import { routeTemplateOf } from './payload-fields';

export type RouteClass =
  | 'public'
  | 'user'
  | 'partner'
  | 'upload'
  | 'ai'
  | 'realtime'
  | 'admin'
  | 'webhook';

/** An entry covers its own address and what is under it; one that ends in `/`, only what is under. */
export const PREFIX_CLASSES: Readonly<Record<string, RouteClass>> = {
  '/api/account': 'public',
  '/api/ads': 'public',
  '/api/auth': 'public',
  '/api/config': 'public',
  '/api/fx': 'public',
  '/api/geo': 'public',
  '/api/remittance/context': 'public',
  '/api/remittance/countries': 'public',
  '/api/reseller/directory': 'public',
  '/api/status': 'public',
  '/api/support': 'public',
  '/api/tracking': 'public',
  '/api/world-gold': 'public',

  '/api/alerts': 'user',
  '/api/chart': 'user',
  '/api/checkout': 'user',
  '/api/drawings': 'user',
  '/api/invoices': 'user',
  '/api/market': 'user',
  '/api/market-data': 'user',
  '/api/notifications': 'user',
  '/api/payments': 'user',
  '/api/remittance/orders': 'user',
  '/api/reseller/claims': 'user',
  '/api/reseller/code-reports': 'user',
  '/api/reseller/problem-cases': 'user',
  '/api/reseller/redeem': 'user',
  '/api/reseller/reviews/mine': 'user',
  '/api/subscription': 'user',
  '/api/tier': 'user',
  '/api/trial': 'user',
  '/api/usage': 'user',
  '/api/user': 'user',

  '/api/affiliate': 'partner',
  '/api/remittance': 'partner',
  '/api/reseller': 'partner',
  '/api/wise': 'partner',

  '/api/chat': 'ai',
  '/api/engine4': 'ai',
  '/api/intake': 'ai',

  '/api/chat/token': 'realtime',
  '/api/realtime': 'realtime',

  '/api/admin': 'admin',
  '/api/disbursement': 'admin',

  // A signature or a secret authenticates these callers, not an account.
  '/api/cron/': 'webhook',
  '/api/webhooks/': 'webhook',
};

/**
 * The routes that take a file, each as `routeTemplateOf` writes it. They are exact addresses, not
 * prefixes: one of them has many other routes under it.
 */
export const UPLOAD_ROUTES: readonly string[] = [
  '/api/admin/resellers/[param]',
  '/api/admin/resellers/[param]/contracts',
  '/api/admin/resellers/[param]/settlements',
  '/api/admin/resellers/crypto-ledger/import',
  '/api/admin/resellers/videos/[param]/bonus-claim',
  '/api/admin/resources',
  '/api/payments/transfer/orders/[param]/slip',
  '/api/remittance/orders/[param]/proof-upload-url',
  '/api/reseller/apply/documents',
  '/api/reseller/problem-cases/[param]/slip',
  '/api/reseller/videos/[param]/bonus-claim',
  '/api/reseller/videos/[param]/bonus-claim/upload-url',
];

const covers = (prefix: string, path: string): boolean =>
  prefix.endsWith('/')
    ? path.startsWith(prefix)
    : path === prefix || path.startsWith(`${prefix}/`);

/** The class of an `/api` path, or null for an address that has none. */
export function routeClassOf(path: string): RouteClass | null {
  if (UPLOAD_ROUTES.includes(routeTemplateOf(path))) return 'upload';
  let longest = '';
  for (const prefix of Object.keys(PREFIX_CLASSES)) {
    if (prefix.length > longest.length && covers(prefix, path)) {
      longest = prefix;
    }
  }
  return PREFIX_CLASSES[longest] ?? null;
}
