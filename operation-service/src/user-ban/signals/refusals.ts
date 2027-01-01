/**
 * The refusals of this service that are reported (order UB-6d2), by route template. The words are
 * the ones the web app matches, from the shared types, so one list serves both.
 */

import {
  UB_OBJECT_REFUSALS,
  UB_SECRET_REFUSALS,
  type UbObjectRefusal,
} from '@trading-alerts/types/user-ban';

/** The routes where a signed-in account gives its password or a one-time code. */
const SECRET_ROUTES: ReadonlySet<string> = new Set([
  '/user/password',
  '/user/2fa/verify-setup',
  '/user/2fa/backup-codes',
  '/user/2fa/disable',
  '/auth/2fa/verify-setup',
  '/auth/2fa/backup-codes',
  '/auth/2fa/disable',
]);

export interface ObjectRouteRefusals {
  /** The web route that forwards here. */
  web: keyof typeof UB_OBJECT_REFUSALS;
  /** The kind of object, as the web app names it. */
  kind: string;
  refusals: readonly UbObjectRefusal[];
  /** The body field that holds the id, when the path does not. */
  bodyField?: string;
}

function objectRoute(
  web: keyof typeof UB_OBJECT_REFUSALS,
  kind: string,
  bodyField?: string
): ObjectRouteRefusals {
  const refusals = UB_OBJECT_REFUSALS[web];
  return { web, kind, refusals, ...(bodyField && { bodyField }) };
}

export const OBJECT_ROUTE_REFUSALS: Readonly<
  Record<string, ObjectRouteRefusals>
> = {
  '/alerts/:id': objectRoute('/api/alerts/[id]', 'alert'),
  '/alerts/line': objectRoute('/api/alerts/line', 'drawing', 'drawingId'),
  '/alerts/line/:id': objectRoute('/api/alerts/line/[id]', 'line-alert'),
  '/drawings/:id': objectRoute('/api/drawings/[id]', 'drawing'),
  '/notifications/:id': objectRoute('/api/notifications/[id]', 'notification'),
  '/notifications/:id/read': objectRoute(
    '/api/notifications/[id]/read',
    'notification'
  ),
  '/user/security-alerts/:id/read': objectRoute(
    '/api/user/security-alerts/[id]/read',
    'security-alert'
  ),
  '/user/sessions/:id': objectRoute('/api/user/sessions/[id]', 'session'),
};

/** What an answer of this service said. */
export interface Answered {
  status: number;
  message: unknown;
  error: unknown;
}

/** Whether the answer refused a password or code at a route that checks one. */
export function isSecretRefusal(route: string, answer: Answered): boolean {
  return (
    SECRET_ROUTES.has(route) &&
    UB_SECRET_REFUSALS.some(
      (refusal) =>
        answer.status === refusal.status && answer.message === refusal.message
    )
  );
}

/** The route's entry, when the answer refused the object asked for. */
export function objectRefusalOf(
  route: string,
  answer: Answered
): ObjectRouteRefusals | undefined {
  const entry = OBJECT_ROUTE_REFUSALS[route];
  const refused = entry?.refusals.some(
    (refusal) =>
      answer.status === refusal.status &&
      (refusal.error === undefined || answer.error === refusal.error) &&
      (refusal.message === undefined || answer.message === refusal.message)
  );
  return refused ? entry : undefined;
}
