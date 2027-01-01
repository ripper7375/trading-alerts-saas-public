/**
 * A signed-in account that is not an administrator was refused an admin API route: the signal of
 * rule UB-AUTHZ-001. The request is read while it is live; the publish runs after the response.
 * Nothing here throws, and nothing changes what the request is answered. Whether the account is
 * named follows the attribution gate of design v1.2 §8.2.
 *
 * @module lib/security/user-ban/privileged-route
 */

import 'server-only';

import { cookies, headers } from 'next/headers';
import { after } from 'next/server';

import { validateOrigin } from '@/lib/csrf';

import { isNotAnAdministrator } from './account-role';
import { adminRouteTemplate } from './admin-routes';
import { emitSignal, type SignalDraft } from './emitter';
import { REQUEST_METHOD_HEADER, REQUEST_PATH_HEADER } from './request-context';
import {
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function reportAdminRouteDenial(
  userId: string,
  /** Asked after the response; false keeps nothing. */
  confirm?: (userId: string) => Promise<boolean>
): Promise<void> {
  try {
    const requestHeaders = await headers();
    const path = requestHeaders.get(REQUEST_PATH_HEADER);
    const method = requestHeaders.get(REQUEST_METHOD_HEADER);
    const route = path ? adminRouteTemplate(path) : null;
    if (!route || !method || isPrefetch(requestHeaders)) return;

    const fetchSite = requestHeaders.get('sec-fetch-site');
    const attributable =
      (fetchSite === null || fetchSite === 'same-origin') &&
      (SAFE_METHODS.has(method) || (await validateOrigin()));

    const requestId = requestIdOf(requestHeaders);
    const site = fetchSiteOf(requestHeaders);
    const jar = await cookies();
    const draft: SignalDraft = {
      ruleId: 'UB-AUTHZ-001',
      actorId: userId,
      attributable,
      ctx: {
        method,
        route,
        status: 403,
        ...(requestId && { requestId }),
        ...(site && { fetchSite: site }),
      },
      ...signalNetAndDevice(requestHeaders, (name) => jar.get(name)?.value),
    };
    after(async () => {
      if (confirm && !(await confirm(userId))) return;
      await emitSignal(draft);
    });
  } catch (error) {
    console.warn(
      '[security] a signal was not made:',
      error instanceof Error ? error.name : 'unknown'
    );
  }
}

/** The same report for an admin API that checks the role itself (order UB-6c1). */
export async function reportInlineAdminDenial(userId: string): Promise<void> {
  await reportAdminRouteDenial(userId, isNotAnAdministrator);
}
