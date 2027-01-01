/**
 * @jest-environment node
 */
/**
 * UB-6a: the admin API route templates. A new admin route must be listed, or this fails with the
 * line to add.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import {
  ADMIN_API_ROUTES,
  adminRouteTemplate,
} from '@/lib/security/user-ban/admin-routes';

const API = join(__dirname, '..', '..', '..', '..', 'app', 'api');

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(full);
    return entry.name === 'route.ts' ? [full] : [];
  });
}

/** `.../app/api/admin/x/[id]/route.ts` → `/api/admin/x/[id]`. */
const templateOf = (file: string): string =>
  `/api/${relative(API, file)
    .replace(/\\/g, '/')
    .replace(/\/route\.ts$/, '')}`;

/** The source without its comments, which mention the guards too. */
const code = (file: string): string =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('ADMIN_API_ROUTES', () => {
  it('lists every API route that reports a refusal, and no other', () => {
    const guarded = routeFiles(API)
      .filter((file) =>
        /\b(requireAdmin|asAdmin|reportInlineAdminDenial)\b/.test(code(file))
      )
      .map(templateOf)
      .sort();
    expect([...ADMIN_API_ROUTES].sort()).toEqual(guarded);
  });

  it('leaves no route under /api/admin out', () => {
    const missing = routeFiles(join(API, 'admin'))
      .map(templateOf)
      .filter((template) => !ADMIN_API_ROUTES.includes(template));
    expect(missing).toEqual([]);
  });
});

describe('adminRouteTemplate', () => {
  it.each([
    ['/api/admin/resources', '/api/admin/resources'],
    ['/api/admin/resources/', '/api/admin/resources'],
    ['/api/admin/affiliates/clx123abc', '/api/admin/affiliates/[id]'],
    [
      '/api/admin/affiliates/clx123abc/suspend',
      '/api/admin/affiliates/[id]/suspend',
    ],
    // A fixed segment wins over a dynamic one.
    ['/api/admin/affiliates/view-as', '/api/admin/affiliates/view-as'],
    [
      '/api/admin/resellers/payout-batches/preview',
      '/api/admin/resellers/payout-batches/preview',
    ],
    [
      '/api/admin/resellers/payout-batches/b1/approve',
      '/api/admin/resellers/payout-batches/[batchId]/[action]',
    ],
    ['/api/admin/%72esources', '/api/admin/resources'],
    ['/api/disbursement/settings', '/api/disbursement/settings'],
  ])('%s is %s', (path, template) => {
    expect(adminRouteTemplate(path)).toBe(template);
  });

  it.each([
    '/api/alerts',
    '/api/admin',
    '/api/admin/does-not-exist',
    '/api/admin/resources/1/2/3',
    '/admin/resources',
    '/api/admin/%ZZ',
  ])('knows no template for %s', (path) => {
    expect(adminRouteTemplate(path)).toBeNull();
  });
});
