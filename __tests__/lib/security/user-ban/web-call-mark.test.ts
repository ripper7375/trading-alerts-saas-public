/**
 * @jest-environment node
 */
/**
 * UB-6d2: the header the web app's service clients add to a signed-in call. Asserted on the real
 * `Request` each client builds.
 */

import { createHmac, hkdfSync } from 'node:crypto';

jest.mock('server-only', () => ({}));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));

import { createMoneyApi } from '@/lib/api/generated/money-api/client';
import { createOperationApi } from '@/lib/api/generated/operation-api/client';
import {
  callMoneyService,
  callMoneyServiceWithToken,
} from '@/lib/money-service/client';
import {
  callOperationService,
  callOperationServiceWithOptionalTokenStatus,
  callOperationServiceWithToken,
  callOperationServiceWithTokenStatus,
} from '@/lib/operation-service/client';
import {
  WEB_CALL_HEADER,
  webCallHeaders,
} from '@/lib/security/user-ban/web-call-mark';

const SECRET = 'test-secret';
const TOKEN = 'header.payload.signature';

const expected = (token: string, secret = SECRET): string =>
  createHmac(
    'sha256',
    Buffer.from(hkdfSync('sha256', secret, '', 'davintrade:web-call:v1', 32))
  )
    .update(token)
    .digest('hex');

const originalFetch = global.fetch;
const originalSecret = process.env['NEXTAUTH_SECRET'];
let sent: Request[] = [];

beforeEach(() => {
  sent = [];
  process.env['NEXTAUTH_SECRET'] = SECRET;
  global.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(input instanceof Request ? input : new Request(input, init));
      return new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
  ) as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = originalFetch;
  process.env['NEXTAUTH_SECRET'] = originalSecret;
});

const headerOf = (): string | null => sent[0]!.headers.get(WEB_CALL_HEADER);

/** A caller that passes the header itself, as a forwarded request could. */
const CALLERS_OWN = { [WEB_CALL_HEADER]: 'from-the-caller' };

const CALLS: Array<[string, (token: string) => Promise<unknown>]> = [
  [
    'operation-service, with a token',
    (token) =>
      callOperationServiceWithToken('/alerts', token, {
        headers: CALLERS_OWN,
      }),
  ],
  [
    'operation-service, with a token and a status',
    (token) =>
      callOperationServiceWithTokenStatus('/alerts', token, {
        method: 'POST',
        headers: CALLERS_OWN,
      }),
  ],
  [
    'operation-service, with an optional token',
    (token) =>
      callOperationServiceWithOptionalTokenStatus('/alerts', token, {
        headers: CALLERS_OWN,
      }),
  ],
  [
    'money-service, with a token',
    (token) =>
      callMoneyServiceWithToken('/v1/wise/recipients/me', token, {
        headers: CALLERS_OWN,
      }),
  ],
  [
    'the typed operation-service client',
    (token) =>
      createOperationApi(token).GET('/alerts', {
        headers: CALLERS_OWN,
      } as never),
  ],
  [
    'the typed money-service client',
    (token) =>
      createMoneyApi(token).GET('/v1/wise/recipients/me', {
        headers: CALLERS_OWN,
      } as never),
  ],
];

describe('the header of a signed-in call', () => {
  it.each(CALLS)(
    '%s: is set over anything the caller passed',
    async (_n, call) => {
      await call(TOKEN);

      expect(sent).toHaveLength(1);
      expect(sent[0]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
      expect(headerOf()).toBe(expected(TOKEN));
    }
  );

  it.each(CALLS)('%s: is left out without a secret', async (_n, call) => {
    delete process.env['NEXTAUTH_SECRET'];
    await call(TOKEN);

    expect(sent[0]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    // Nothing of the app's making: what the caller passed at most.
    expect([null, 'from-the-caller']).toContain(headerOf());
  });

  it('is different for each token', async () => {
    expect(webCallHeaders('a.b.c')).not.toEqual(webCallHeaders(TOKEN));
    expect(webCallHeaders(TOKEN)).toEqual({
      [WEB_CALL_HEADER]: expected(TOKEN),
    });
  });

  it('is not made without a token or a secret', () => {
    expect(webCallHeaders(null)).toEqual({});
    expect(webCallHeaders('')).toEqual({});
    delete process.env['NEXTAUTH_SECRET'];
    expect(webCallHeaders(TOKEN)).toEqual({});
  });

  it('is not sent by a call with no token', async () => {
    await callOperationService('/auth/login', { method: 'POST' });
    await callMoneyService('/v1/health');
    await callOperationServiceWithOptionalTokenStatus('/user/2fa/verify', null);
    await createOperationApi(null).GET('/health' as never);
    await createMoneyApi(null).GET('/health' as never);

    expect(sent).toHaveLength(5);
    expect(sent.map((call) => call.headers.get(WEB_CALL_HEADER))).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
