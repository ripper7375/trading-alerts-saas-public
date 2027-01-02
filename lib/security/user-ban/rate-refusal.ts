/**
 * Tells detection that the web app refused a signed-in account for its rate (rule UB-API-001, order
 * UB-7c3a). The request is read while it is live; the rest runs after the response. Only headers are
 * read. Nothing here throws, and nothing changes what the request is answered. A refusal another
 * service answered is that service's to report, not this one's.
 *
 * Only a report that can be charged to the account is sent (attribution gate, design v1.2 §8.2).
 *
 * @module lib/security/user-ban/rate-refusal
 */

import 'server-only';

import { headers } from 'next/headers';
import { after } from 'next/server';

import { validateOrigin } from '@/lib/csrf';

import { isNotAnAdministrator } from './account-role';
import { detectionIsOn, emitSignal, type SignalDraft } from './emitter';
import { routeTemplateOf } from './payload-fields';
import { REQUEST_METHOD_HEADER, REQUEST_PATH_HEADER } from './request-context';
import {
  cookieOf,
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const failed = (error: unknown): void => {
  // The kind only: a message can quote what it was given.
  console.warn(
    '[security] a signal was not made:',
    error instanceof Error ? error.name : 'unknown'
  );
};

/** What is to be sent about the current request, or null when it is not the account's own. */
async function draftOf(userId: string): Promise<SignalDraft | null> {
  const requestHeaders = await headers();
  const path = requestHeaders.get(REQUEST_PATH_HEADER);
  const method = requestHeaders.get(REQUEST_METHOD_HEADER);
  const site = requestHeaders.get('sec-fetch-site');
  if (
    !path ||
    !method ||
    isPrefetch(requestHeaders) ||
    (site !== null && site !== 'same-origin') ||
    (!SAFE_METHODS.has(method) && !(await validateOrigin()))
  ) {
    return null;
  }

  const requestId = requestIdOf(requestHeaders);
  const fetchSite = fetchSiteOf(requestHeaders);
  return {
    ruleId: 'UB-API-001',
    actorId: userId,
    attributable: true,
    ctx: {
      method,
      route: routeTemplateOf(path),
      status: 429,
      ...(requestId && { requestId }),
      ...(fetchSite && { fetchSite }),
    },
    ...signalNetAndDevice(requestHeaders, (name) =>
      cookieOf(requestHeaders, name)
    ),
  };
}

export async function reportRateRefusal(userId: string): Promise<void> {
  try {
    const draft = await draftOf(userId);
    if (!draft) return;
    after(async () => {
      try {
        // The mode first: while it is off, the account is not read.
        if (!(await detectionIsOn(draft.ruleId))) return;
        if (!(await isNotAnAdministrator(userId))) return;
        await emitSignal(draft);
      } catch (error) {
        failed(error);
      }
    });
  } catch (error) {
    failed(error);
  }
}
