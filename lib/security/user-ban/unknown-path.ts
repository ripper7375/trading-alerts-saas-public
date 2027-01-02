/**
 * Records that a signed-in account asked for an API address that does not exist (order UB-7c1).
 * Called by the catch-all route; all of the work runs after the response. Recording only: the
 * answer is not touched, and nothing here throws.
 *
 * Only a report that can be charged to the account is sent (attribution gate, design v1.2 §8.2).
 *
 * @module lib/security/user-ban/unknown-path
 */

import 'server-only';

import {
  resolveUbConfig,
  type UbSignalEvidence,
} from '@trading-alerts/types/user-ban';
import { after } from 'next/server';

import { getSession } from '@/lib/auth/session';
import { validateOrigin } from '@/lib/csrf';
import { identityKeyring } from '@/lib/identity/device-cookies';

import { isNotAnAdministrator } from './account-role';
import { readConfigRows } from './config-rows';
import { detectionIsOn, emitSignal } from './emitter';
import {
  cookieOf,
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ROUTE_TEMPLATE = '/api/[...unknown]';
const LIST_KEY = 'user_ban.decoy_paths';
const LIST_TTL_MS = 10_000;

let list: { at: number; paths: ReadonlySet<string> } | undefined;

/** Makes the next report read the list again. */
export function forgetDecoyPaths(): void {
  list = undefined;
}

const withoutTrailingSlash = (path: string): string => path.replace(/\/+$/, '');

async function decoyPaths(): Promise<ReadonlySet<string>> {
  if (!list || Date.now() - list.at >= LIST_TTL_MS) {
    const [row] = await readConfigRows([LIST_KEY]);
    const paths = resolveUbConfig(LIST_KEY, row?.value).value as string[];
    list = { at: Date.now(), paths: new Set(paths.map(withoutTrailingSlash)) };
  }
  return list.paths;
}

/** The address under the key ring, never as text; undefined without a ring. */
function keyed(address: string): UbSignalEvidence | undefined {
  const keyring = identityKeyring();
  return keyring
    ? {
        field: 'path',
        valueSha256: keyring.hmacIdentifier(`path:${address}`).hash,
      }
    : undefined;
}

async function publish(request: Request, address: string): Promise<void> {
  const { headers, method } = request;
  const site = headers.get('sec-fetch-site');
  if (isPrefetch(headers) || (site !== null && site !== 'same-origin')) return;
  // The mode first: while it is off, no session is read.
  if (
    !(await detectionIsOn('UB-REC-001')) &&
    !(await detectionIsOn('UB-HP-001'))
  ) {
    return;
  }

  const writes = !SAFE_METHODS.has(method);
  if (writes && !(await validateOrigin(request))) return;
  const user = (await getSession())?.user;
  if (!user?.id || user.role === 'ADMIN') return;
  if (!(await isNotAnAdministrator(user.id))) return;

  const decoy = writes && (await decoyPaths()).has(address);
  const evidence = decoy ? undefined : keyed(address);
  if (!decoy && !evidence) return;

  const fetchSite = fetchSiteOf(headers);
  const requestId = requestIdOf(headers);
  await emitSignal({
    ruleId: decoy ? 'UB-HP-001' : 'UB-REC-001',
    actorId: user.id,
    attributable: true,
    ctx: {
      method,
      // A listed address is named; any other is only sent keyed.
      route: decoy ? address : ROUTE_TEMPLATE,
      status: 404,
      ...(requestId && { requestId }),
      ...(fetchSite && { fetchSite }),
    },
    ...signalNetAndDevice(headers, (name) => cookieOf(headers, name)),
    ...(evidence && { evidence }),
  });
}

const failed = (error: unknown): void => {
  // The kind only: a message can quote what it was given.
  console.warn(
    '[security] a signal was not made:',
    error instanceof Error ? error.name : 'unknown'
  );
};

export function reportUnknownPath(request: Request, address: string): void {
  try {
    after(() => publish(request, address).catch(failed));
  } catch (error) {
    failed(error);
  }
}
