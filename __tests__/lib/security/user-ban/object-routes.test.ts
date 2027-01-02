/**
 * @jest-environment node
 */
/**
 * UB-6c2: every user API route that takes an object id reports a refusal, or is listed here with
 * the reason it does not. A new route with an id in its path fails this until it is decided.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { ADMIN_API_ROUTES } from '@/lib/security/user-ban/admin-routes';
import { OBJECT_ROUTES } from '@/lib/security/user-ban/object-routes';

const API = join(__dirname, '..', '..', '..', '..', 'app', 'api');

/** Routes with an id in their path that report nothing, and why. */
const NOT_REPORTED: Record<string, string> = {
  '/api/[...unknown]': 'addresses no other route answers, no object id',
  '/api/affiliate/dashboard/resources/[id]/copy':
    'marketing files every affiliate may use',
  '/api/affiliate/dashboard/resources/[id]/download':
    'marketing files every affiliate may use',
  '/api/auth/[...nextauth]': 'the sign-in library, no object id',
  '/api/tier/check/[symbol]': 'market symbols everyone shares',
};

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(full);
    return entry.name === 'route.ts' ? [full] : [];
  });
}

/** `.../app/api/x/[id]/route.ts` → `/api/x/[id]`. */
const templateOf = (file: string): string =>
  `/api/${relative(API, file)
    .replace(/\\/g, '/')
    .replace(/\/route\.ts$/, '')}`;

const sourceOf = (template: string): string =>
  readFileSync(
    join(API, ...template.replace('/api/', '').split('/'), 'route.ts'),
    'utf8'
  );

const templates = routeFiles(API).map(templateOf);
const userRoutesWithIds = templates.filter(
  (template) =>
    /\[[^\]]+\]/.test(template) &&
    !template.startsWith('/api/admin/') &&
    !ADMIN_API_ROUTES.includes(template)
);

describe('object routes', () => {
  it('reports on every user route that takes an object id, or says why not', () => {
    const undecided = userRoutesWithIds.filter(
      (template) => !(template in OBJECT_ROUTES) && !(template in NOT_REPORTED)
    );
    expect(undecided).toEqual([]);
  });

  it('lists no route that is gone', () => {
    const gone = [
      ...Object.keys(OBJECT_ROUTES),
      ...Object.keys(NOT_REPORTED),
    ].filter((template) => !templates.includes(template));
    expect(gone).toEqual([]);
  });

  it('never lists a route as both', () => {
    expect(
      Object.keys(OBJECT_ROUTES).filter((route) => route in NOT_REPORTED)
    ).toEqual([]);
  });

  it.each(Object.keys(OBJECT_ROUTES))(
    '%s names itself when it reports',
    (route) => {
      const source = sourceOf(route);
      expect(source).toContain('@/lib/security/user-ban/object-signal');
      expect(source).toContain(`'${route}'`);
    }
  );

  it('names a kind for every route', () => {
    for (const kind of Object.values(OBJECT_ROUTES)) {
      expect(kind).toMatch(/^[a-z]+(-[a-z]+)?$/);
    }
  });
});
