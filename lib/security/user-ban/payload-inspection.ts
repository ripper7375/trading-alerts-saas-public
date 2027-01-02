/**
 * Looks at what a signed-in account sends to the API and records hostile input (design v1.2 §8,
 * order UB-6b), a field only the server sets (order UB-6c3), a filter object or an internal
 * address where a value was expected (order UB-7c2), and a body declared as JSON that cannot be
 * used (order UB-7c3a). Recording only: the request is never changed, delayed past reading its own
 * body, or answered differently. Called by `proxy.ts`.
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
  type PayloadRuleId,
  type PayloadSource,
} from './matchers';
import {
  bodyFields,
  operatorObject,
  queryFields,
  routeTemplateOf,
  serverSetField,
  type RequestField,
} from './payload-fields';
import { routeClassOf } from './route-classes';
import {
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_BODY_BYTES = 64 * 1024;
const MAX_USER_AGENT_LENGTH = 512;
const MAX_JSON_DEPTH = 32;
/** See the attribution gate (design v1.2 §8.2). */
const OWN_REQUEST_ONLY = new Set(['UB-INJ-002', 'UB-INJ-006']);

interface Input extends RequestField {
  source: PayloadSource;
}

/** One thing to record. */
interface Hit {
  ruleId: PayloadRuleId | 'UB-INJ-002';
  matchClass: string;
  field: string;
  extract: string;
  /** Absent where nothing of the value may be kept. */
  value?: string;
}

interface SentBody {
  /** The parsed JSON; undefined for anything else. */
  value?: unknown;
  /** Declared as JSON, not empty, and unparseable or nested too deep. */
  malformed: boolean;
}

const declaresJson = (type: string): boolean => {
  const media = type.split(';', 1)[0]!.trim();
  return media === 'application/json' || media.endsWith('+json');
};

/** Whether arrays and objects sit inside one another more than the limit. No recursion. */
function nestsTooDeep(value: unknown): boolean {
  let level: unknown[] = [value];
  for (let depth = 0; level.length > 0; depth += 1) {
    const below: unknown[] = [];
    for (const item of level) {
      if (typeof item !== 'object' || item === null) continue;
      if (depth >= MAX_JSON_DEPTH) return true;
      for (const child of Object.values(item)) below.push(child);
    }
    level = below;
  }
  return false;
}

/** The body, read from a copy. One that is too large or of another type is not looked at. */
async function jsonBody(request: NextRequest): Promise<SentBody> {
  const unread: SentBody = { malformed: false };
  if (!BODY_METHODS.has(request.method)) return unread;
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (type && !type.includes('json') && !type.startsWith('text/plain')) {
    return unread;
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return unread;
  }
  const reader = request.clone().body?.getReader();
  if (!reader) return unread;

  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      void reader.cancel().catch(() => undefined);
      return unread;
    }
    chunks.push(value);
  }
  // Decoded as the route's own `request.json()` does, a byte order mark dropped.
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    const value = JSON.parse(text) as unknown;
    return { value, malformed: declaresJson(type) && nestsTooDeep(value) };
  } catch {
    return { malformed: declaresJson(type) && text !== '' };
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

const withoutPositions = (field: string): string =>
  field.replace(/\[\d{1,10}\]/g, '');

/** At most two of the matches. */
function twoFields(hits: Hit[]): Hit[] {
  const [first] = hits;
  if (!first) return [];
  const name = withoutPositions(first.field);
  const others = hits.filter((hit) => withoutPositions(hit.field) !== name);
  const second = others.find((hit) => hit.value === first.value) ?? others[0];
  return second ? [first, second] : [first];
}

/** The matches to record. */
function matchesOf(inputs: Input[]): Hit[] {
  const found = new Map<PayloadRuleId, Hit>();
  const addresses: Hit[] = [];
  for (const input of inputs) {
    for (const match of matchPayload(input.value, input.source, input.field)) {
      const hit = { ...match, field: input.field, value: input.value };
      if (match.ruleId === 'UB-INJ-006') addresses.push(hit);
      else if (!found.has(match.ruleId)) found.set(match.ruleId, hit);
    }
  }
  return [...found.values(), ...twoFields(addresses)];
}

/** An object shaped like a database filter: its field and key names, and no value. */
function filterHits(body: unknown): Hit[] {
  const found = operatorObject(body);
  return found
    ? [
        {
          ruleId: 'UB-INJ-002',
          matchClass: 'orm.operator',
          field: found.field,
          extract: found.operators.join(', '),
        },
      ]
    : [];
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
  // Machine callers are not looked at.
  if (routeClassOf(path) === 'webhook') return;
  // The mode first: while it is off, nothing of the request is read.
  const payloads = detectionLooksOn('UB-INJ-001', later);
  const fields = detectionLooksOn('UB-AUTHZ-003', later);
  const bodies = detectionLooksOn('UB-API-002', later);
  if (!payloads && !fields && !bodies) return;
  if (isPrefetch(request.headers)) return;

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    cookieName: SESSION_COOKIE_NAME,
  });
  const userId = typeof token?.['id'] === 'string' ? token['id'] : null;
  // An administrator is never scored, and a "view as" session is an administrator's.
  if (!userId || token?.['role'] === 'ADMIN') return;

  const { value: body, malformed } = await jsonBody(request);
  const matches = payloads
    ? [...filterHits(body), ...matchesOf(inputsOf(request, path, body))]
    : [];
  const serverSet = fields ? serverSetField(body) : null;
  const unusable = bodies && malformed;
  if (matches.length === 0 && !serverSet && !unusable) return;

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
    for (const hit of matches) {
      if (!ownRequest && OWN_REQUEST_ONLY.has(hit.ruleId)) continue;
      await emitSignal({
        ...sent,
        ruleId: hit.ruleId,
        // The attribution gate and its exception (design v1.2 §8.2).
        attributable: ownRequest || hit.matchClass === 'tool.scanner',
        evidence: evidenceOf(hit),
      });
    }
    if (!(serverSet || unusable) || !ownRequest) return;
    if (!(await mayCharge(request, userId))) return;
    if (serverSet) {
      await emitSignal({
        ...sent,
        ruleId: 'UB-AUTHZ-003',
        attributable: true,
        evidence: { field: serverSet },
      });
    }
    // The method and route only: nothing of the body.
    if (unusable) {
      await emitSignal({ ...sent, ruleId: 'UB-API-002', attributable: true });
    }
  };
  later(publish());
}
