/**
 * Tells detection that a signed-in account was refused an object (rule UB-AUTHZ-002, order
 * UB-6c2). Called once the answer is decided; the publish runs after the response. Only a digest of
 * the id is sent, never the id. Nothing here throws except to pass a caught error on, and nothing
 * changes what the request is answered.
 *
 * Only a report that can be charged to the account is sent (attribution gate, design v1.2 §8.2).
 *
 * @module lib/security/user-ban/object-signal
 */

import 'server-only';

import { createHash } from 'node:crypto';

import {
  UB_OBJECT_REFUSALS,
  type UbObjectRefusal,
} from '@trading-alerts/types/user-ban';
import { after } from 'next/server';

import { validateOrigin } from '@/lib/csrf';

import { isNotAnAdministrator } from './account-role';
import { emitSignal } from './emitter';
import { OBJECT_ROUTES, type ObjectRoute } from './object-routes';
import {
  cookieOf,
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The request that asked for an object, and who sent it. */
export interface ObjectContext {
  route: ObjectRoute;
  user: { id: string; role?: string | null };
  request: Request;
  /** The id asked for, or a way to read it after the response. */
  objectId: string | (() => Promise<unknown>);
}

const failed = (error: unknown): void => {
  // The kind only: a message can quote what it was given.
  console.warn(
    '[security] a signal was not made:',
    error instanceof Error ? error.name : 'unknown'
  );
};

async function publish(context: ObjectContext, status: number): Promise<void> {
  const { objectId, request, route, user } = context;
  const { headers, method } = request;
  const site = headers.get('sec-fetch-site');
  if (
    isPrefetch(headers) ||
    (site !== null && site !== 'same-origin') ||
    (!SAFE_METHODS.has(method) && !(await validateOrigin(request))) ||
    !(await isNotAnAdministrator(user.id))
  ) {
    return;
  }

  const id = typeof objectId === 'function' ? await objectId() : objectId;
  if (typeof id !== 'string' || id === '') return;

  const fetchSite = fetchSiteOf(headers);
  const requestId = requestIdOf(headers);
  await emitSignal({
    ruleId: 'UB-AUTHZ-002',
    actorId: user.id,
    attributable: true,
    ctx: {
      method,
      route,
      status,
      ...(requestId && { requestId }),
      ...(fetchSite && { fetchSite }),
    },
    ...signalNetAndDevice(headers, (name) => cookieOf(headers, name)),
    evidence: {
      field: OBJECT_ROUTES[route],
      valueSha256: createHash('sha256').update(id).digest('hex'),
    },
  });
}

/** An object that is not the account's, or does not exist. */
export function reportObjectRefusal(
  context: ObjectContext,
  status: number
): void {
  // An administrator is never scored, and a "view as" session is an administrator's.
  if (context.user.role === 'ADMIN') return;
  try {
    after(() => publish(context, status).catch(failed));
  } catch (error) {
    failed(error);
  }
}

/** For an answer of another service: reports what it refused about the object, nothing else. */
export function reportForwardedObjectRefusal(
  context: ObjectContext,
  error: unknown
): void {
  if (typeof error !== 'object' || error === null) return;
  const { status, body } = error as {
    status?: number;
    body?: { error?: unknown; message?: unknown };
  };
  const refusals: readonly UbObjectRefusal[] =
    (UB_OBJECT_REFUSALS as Partial<Record<string, readonly UbObjectRefusal[]>>)[
      context.route
    ] ?? [];
  const aboutTheObject = refusals.some(
    (refusal) =>
      status === refusal.status &&
      (refusal.error === undefined || body?.error === refusal.error) &&
      (refusal.message === undefined || body?.message === refusal.message)
  );
  if (aboutTheObject) reportObjectRefusal(context, status as number);
}

/** For `.catch` on a forwarded call: looks at the refusal and passes it on unchanged. */
export function reportingForwarded(
  context: ObjectContext
): (error: unknown) => never {
  return (error) => {
    reportForwardedObjectRefusal(context, error);
    throw error;
  };
}

/**
 * For a library call that throws its refusal: reports the object's own "not found", told apart by
 * its words, and passes on what the call returned or threw, unchanged.
 */
export async function reportingMissing<T>(
  work: T | Promise<T>,
  context: ObjectContext,
  words: string
): Promise<T> {
  try {
    return await work;
  } catch (error) {
    const { status, message } = (error ?? {}) as {
      status?: unknown;
      message?: unknown;
    };
    if (status === 404 && message === words) reportObjectRefusal(context, 404);
    throw error;
  }
}
