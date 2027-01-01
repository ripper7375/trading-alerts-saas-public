/**
 * Looks at what a signed-in account sends to the API and records hostile input (design v1.2 §8,
 * order UB-6b), and a field only the server sets (order UB-6c3). Recording only: the request is
 * never changed, delayed past reading its own body, or answered differently. Called by `proxy.ts`.
 *
 * @module lib/security/user-ban/payload-inspection
 */

import 'server-only';

import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { validateOrigin } from '@/lib/csrf';
import { SESSION_COOKIE_NAME } from '@/lib/operation-service/cookies';

import { readAccountRole } from './config-rows';
import { detectionLooksOn, emitSignal } from './emitter';
import { evidenceOf } from './evidence';
import {
  matchPayload,
  type PayloadMatch,
  type PayloadRuleId,
  type PayloadSource,
} from './matchers';
import {
  bodyFields,
  queryFields,
  routeTemplateOf,
  serverSetField,
  type RequestField,
} from './payload-fields';
import {
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';

/** Machine callers: their own signature or secret authenticates them, not an account. */
const EXCLUDED_PREFIXES = ['/api/webhooks/', '/api/cron/'];
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_BODY_BYTES = 64 * 1024;
const MAX_USER_AGENT_LENGTH = 512;

interface Input extends RequestField {
  source: PayloadSource;
}

/** The parsed JSON body, read from a copy; undefined for anything else. */
async function jsonBody(request: NextRequest): Promise<unknown> {
  if (!BODY_METHODS.has(request.method)) return undefined;
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (type && !type.includes('json') && !type.startsWith('text/plain')) {
    return undefined;
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return undefined;
  }
  const reader = request.clone().body?.getReader();
  if (!reader) return undefined;

  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      void reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function inputsOf(request: NextRequest, path: string, body: unknown): Input[] {
  const userAgent = request.headers
    .get('user-agent')
    ?.slice(0, MAX_USER_AGENT_LENGTH);
  const from = (source: PayloadSource, fields: RequestField[]): Input[] =>
    fields.map((field) => ({ ...field, source }));
  return [
    ...from(
      'userAgent',
      userAgent ? [{ field: 'header.user-agent', value: userAgent }] : []
    ),
    ...from('path', [{ field: 'path', value: path }]),
    ...from('query', queryFields(request.nextUrl.searchParams)),
    ...from('body', bodyFields(body)),
  ];
}

/** The first match of each rule. */
function firstMatches(
  inputs: Input[]
): Array<{ input: Input; match: PayloadMatch }> {
  const found = new Map<PayloadRuleId, { input: Input; match: PayloadMatch }>();
  for (const input of inputs) {
    for (const match of matchPayload(input.value, input.source, input.field)) {
      if (!found.has(match.ruleId)) found.set(match.ruleId, { input, match });
    }
  }
  return [...found.values()];
}

/** Whether the account is not an administrator and the request may be laid to it. */
async function mayCharge(
  request: NextRequest,
  userId: string
): Promise<boolean> {
  try {
    if (!(await validateOrigin(request))) return false;
    const role = await readAccountRole(userId);
    return role !== undefined && role !== 'ADMIN';
  } catch (error) {
    // The kind only: a database message can quote the values it was given.
    console.warn(
      '[security] a signal was not made:',
      error instanceof Error ? error.name : 'unknown'
    );
    return false;
  }
}

/**
 * `later` takes work that must not hold the request up. Nothing is thrown for the caller's sake:
 * the proxy catches.
 */
export async function inspectPayload(
  request: NextRequest,
  path: string,
  later: (work: Promise<unknown>) => void
): Promise<void> {
  if (EXCLUDED_PREFIXES.some((prefix) => path.startsWith(prefix))) return;
  // The mode first: while it is off, nothing of the request is read.
  const payloads = detectionLooksOn('UB-INJ-001', later);
  const fields = detectionLooksOn('UB-AUTHZ-003', later);
  if (!payloads && !fields) return;
  if (isPrefetch(request.headers)) return;

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    cookieName: SESSION_COOKIE_NAME,
  });
  const userId = typeof token?.['id'] === 'string' ? token['id'] : null;
  // An administrator is never scored, and a "view as" session is an administrator's.
  if (!userId || token?.['role'] === 'ADMIN') return;

  const body = await jsonBody(request);
  const matches = payloads ? firstMatches(inputsOf(request, path, body)) : [];
  const serverSet = fields ? serverSetField(body) : null;
  if (matches.length === 0 && !serverSet) return;

  const hasCookie = request.cookies
    .getAll()
    .some(({ name }) => name.startsWith(SESSION_COOKIE_NAME));
  const bearer =
    !hasCookie &&
    (request.headers.get('authorization') ?? '').startsWith('Bearer ');
  const site = request.headers.get('sec-fetch-site');
  const ownRequest = bearer || site === null || site === 'same-origin';

  const requestId = requestIdOf(request.headers);
  const fetchSite = fetchSiteOf(request.headers);
  const { net, device } = signalNetAndDevice(
    request.headers,
    (name) => request.cookies.get(name)?.value
  );

  const sent = {
    actorId: userId,
    src: 'proxy',
    authKind: bearer ? 'bearer' : 'cookie',
    ctx: {
      method: request.method,
      route: routeTemplateOf(path),
      ...(requestId && { requestId }),
      ...(fetchSite && { fetchSite }),
    },
    net,
    device,
  } as const;

  const publish = async (): Promise<void> => {
    for (const { input, match } of matches) {
      await emitSignal({
        ...sent,
        ruleId: match.ruleId,
        // The attribution gate and its exception (design v1.2 §8.2).
        attributable: ownRequest || match.matchClass === 'tool.scanner',
        evidence: evidenceOf({
          field: input.field,
          matchClass: match.matchClass,
          extract: match.extract,
          value: input.value,
        }),
      });
    }
    if (serverSet && ownRequest && (await mayCharge(request, userId))) {
      await emitSignal({
        ...sent,
        ruleId: 'UB-AUTHZ-003',
        attributable: true,
        evidence: { field: serverSet },
      });
    }
  };
  later(publish());
}
