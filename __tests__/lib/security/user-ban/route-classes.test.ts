/**
 * @jest-environment node
 *
 * UB-7c2: every API route has a class. A route added under a new address fails this file until
 * the address is listed in `route-classes.ts` (design v1.2 §8.5 and §18).
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  PREFIX_CLASSES,
  UPLOAD_ROUTES,
  routeClassOf,
} from '@/lib/security/user-ban/route-classes';
import { routeTemplateOf } from '@/lib/security/user-ban/payload-fields';

const API = join(process.cwd(), 'app', 'api');
/** The answer to an address no route has: it belongs to no class. */
const UNKNOWN = '/api/[...unknown]';
/** Step one of an upload that goes straight to storage: no form is read here. */
const PRESIGNED_UPLOADS = [
  '/api/remittance/orders/[reference]/proof-upload-url',
  '/api/reseller/videos/[videoId]/bonus-claim/upload-url',
];
const READS_A_FORM = /\b(?:formData|parseMultipart)\s*\(/;

const routes = (readdirSync(API, { recursive: true }) as string[])
  .map((name) => name.replaceAll('\\', '/'))
  .filter((name) => /(?:^|\/)route\.[jt]sx?$/.test(name))
  .map((file) => ({
    path: `/api/${file.replace(/\/?route\.[jt]sx?$/, '')}`,
    source: readFileSync(join(API, file), 'utf8'),
  }))
  .filter(({ path }) => path !== UNKNOWN);

const under = (prefix: string, path: string): boolean =>
  prefix.endsWith('/')
    ? path.startsWith(prefix)
    : path === prefix || path.startsWith(`${prefix}/`);

describe('the route classes', () => {
  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(300);
  });

  // A failure here: list the new address in lib/security/user-ban/route-classes.ts.
  it('gives every API route a class (list new ones in route-classes.ts)', () => {
    const without = routes
      .filter(({ path }) => routeClassOf(path) === null)
      .map(({ path }) => path);
    expect(without).toEqual([]);
  });

  it('gives none to an address under a new prefix', () => {
    expect(routeClassOf('/api/brand-new/thing')).toBeNull();
    expect(routeClassOf('/api')).toBeNull();
    // A prefix ends at a slash.
    expect(routeClassOf('/api/usergroups')).toBeNull();
  });

  it('has no entry that matches all of /api', () => {
    const wide = Object.keys(PREFIX_CLASSES).filter(
      (prefix) => !/^\/api\/[a-z0-9-]/.test(prefix)
    );
    expect(wide).toEqual([]);
  });

  it('has no entry that matches no route', () => {
    const unused = [
      ...Object.keys(PREFIX_CLASSES).filter(
        (prefix) => !routes.some(({ path }) => under(prefix, path))
      ),
      ...UPLOAD_ROUTES.filter(
        (entry) => !routes.some(({ path }) => routeTemplateOf(path) === entry)
      ),
    ];
    expect(unused).toEqual([]);
  });

  it('puts every route that reads a form, and no other, in the upload class', () => {
    const expected = routes
      .filter(
        ({ path, source }) =>
          READS_A_FORM.test(source) || PRESIGNED_UPLOADS.includes(path)
      )
      .map(({ path }) => path);
    const found = routes
      .filter(({ path }) => routeClassOf(path) === 'upload')
      .map(({ path }) => path);
    expect(found.sort()).toEqual(expected.sort());
  });

  it('calls the webhooks and the cron jobs, and nothing else, machine calls', () => {
    const webhook = routes
      .filter(({ path }) => routeClassOf(path) === 'webhook')
      .map(({ path }) => path);
    const expected = routes
      .filter(({ path }) => /^\/api\/(?:webhooks|cron)\//.test(path))
      .map(({ path }) => path);
    expect(webhook).toEqual(expected);
    expect(webhook.length).toBeGreaterThan(0);
    // The bare address is not one of them.
    expect(routeClassOf('/api/cron')).toBeNull();
  });

  it.each([
    ['/api/alerts', 'user'],
    ['/api/alerts/cm5abc123def456ghi789jkl0', 'user'],
    ['/api/market-data/ohlcv', 'user'],
    ['/api/auth/token-login', 'public'],
    ['/api/reseller/dashboard', 'partner'],
    ['/api/reseller/directory', 'public'],
    ['/api/reseller/redeem', 'user'],
    ['/api/reseller/reviews', 'partner'],
    ['/api/reseller/reviews/mine', 'user'],
    ['/api/chat/message', 'ai'],
    ['/api/chat/token', 'realtime'],
    ['/api/admin/users', 'admin'],
    ['/api/admin/resellers/cm5abc123def456ghi789jkl0', 'upload'],
    ['/api/admin/resellers/applications', 'admin'],
    ['/api/payments/transfer/orders/DT-7F3A91/slip', 'upload'],
    ['/api/remittance/countries', 'public'],
    ['/api/remittance/context', 'public'],
    ['/api/remittance/orders/RMT-PH-20270102-ABCD/proof-upload-url', 'upload'],
    ['/api/remittance/orders', 'user'],
    ['/api/remittance/orders/DTR-7F3A91', 'user'],
    ['/api/remittance/agent/queue', 'partner'],
    ['/api/webhooks/stripe', 'webhook'],
  ])('%s is %s, by the longest match', (path, routeClass) => {
    expect(routeClassOf(path)).toBe(routeClass);
  });
});
