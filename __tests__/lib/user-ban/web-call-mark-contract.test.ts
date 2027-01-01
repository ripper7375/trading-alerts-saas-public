/**
 * @jest-environment node
 *
 * UB-6d2: three runtimes keep their own copy of small things that must agree. This test holds the
 * web app's header to the check of both services, and the services' route tables to the web app's.
 * It imports only files that need no installed service.
 */

import { UB_OBJECT_REFUSALS } from '@trading-alerts/types/user-ban';

import {
  WEB_CALL_HEADER,
  webCallHeaders,
} from '@/lib/security/user-ban/web-call-mark';
import { OBJECT_ROUTES } from '@/lib/security/user-ban/object-routes';

import {
  WEB_CALL_HEADER as MONEY_HEADER,
  isWebCall as isWebCallAtMoney,
} from '../../../money-service/src/security-signals/web-call-mark';
import {
  RECIPIENT_REFUSAL,
  RECIPIENT_ROUTES,
} from '../../../money-service/src/security-signals/refusals';
import { OBJECT_ROUTE_REFUSALS } from '../../../operation-service/src/user-ban/signals/refusals';
import {
  WEB_CALL_HEADER as OPERATION_HEADER,
  isWebCall as isWebCallAtOperation,
} from '../../../operation-service/src/user-ban/signals/web-call-mark';

jest.mock('server-only', () => ({}));

const TOKEN = 'header.payload.signature';
const SERVICES = [
  ['operation-service', isWebCallAtOperation],
  ['money-service', isWebCallAtMoney],
] as const;

const originalSecret = process.env['NEXTAUTH_SECRET'];
beforeEach(() => {
  process.env['NEXTAUTH_SECRET'] = 'test-secret';
});
afterAll(() => {
  process.env['NEXTAUTH_SECRET'] = originalSecret;
});

const webRequest = (token: string): Record<string, string> => ({
  authorization: `Bearer ${token}`,
  ...webCallHeaders(token),
});

describe('the header of the web app', () => {
  it('has one name in the three runtimes', () => {
    expect(OPERATION_HEADER).toBe(WEB_CALL_HEADER);
    expect(MONEY_HEADER).toBe(WEB_CALL_HEADER);
    // Header names reach a service in lower case.
    expect(WEB_CALL_HEADER).toBe(WEB_CALL_HEADER.toLowerCase());
  });

  describe.each(SERVICES)('read by %s', (_name, isWebCall) => {
    it('is recognised for the token it was made for', () => {
      expect(isWebCall(webRequest(TOKEN))).toBe(true);
    });

    it('is not recognised for another token', () => {
      expect(
        isWebCall({
          ...webRequest(TOKEN),
          authorization: 'Bearer another.token.here',
        })
      ).toBe(false);
    });

    it.each([
      ['absent', undefined],
      ['empty', ''],
      ['made up', 'a'.repeat(64)],
      ['cut short', webCallHeaders(TOKEN)[WEB_CALL_HEADER]?.slice(0, 63)],
      ['sent twice', 'x, y'],
    ])('is not recognised when %s', (_case, mark) => {
      expect(
        isWebCall({
          authorization: `Bearer ${TOKEN}`,
          [WEB_CALL_HEADER]: mark,
        })
      ).toBe(false);
    });

    it('is not recognised without a token', () => {
      expect(isWebCall({ ...webCallHeaders(TOKEN) })).toBe(false);
      expect(isWebCall({ ...webRequest(TOKEN), authorization: TOKEN })).toBe(
        false
      );
    });

    it('is not recognised when the secrets differ or one is missing', () => {
      const sent = webRequest(TOKEN);
      process.env['NEXTAUTH_SECRET'] = 'another-secret';
      expect(isWebCall(sent)).toBe(false);
      delete process.env['NEXTAUTH_SECRET'];
      expect(isWebCall(sent)).toBe(false);
    });
  });
});

describe('the objects a service refuses', () => {
  const kindOf: Record<string, string> = OBJECT_ROUTES;
  const refusalsOf: Record<string, unknown> = UB_OBJECT_REFUSALS;

  it('are named as the web app names them', () => {
    for (const [route, entry] of Object.entries(OBJECT_ROUTE_REFUSALS)) {
      expect({ route, kind: entry.kind }).toEqual({
        route,
        kind: kindOf[entry.web],
      });
      expect(entry.refusals).toEqual(refusalsOf[entry.web]);
    }
  });

  it('cover every route of the web table that operation-service answers', () => {
    const covered = new Set(
      Object.values(OBJECT_ROUTE_REFUSALS).map((entry) => entry.web)
    );
    expect([...covered].sort()).toEqual(
      Object.keys(refusalsOf)
        .filter((route) => route !== '/api/wise/recipients/[id]/revalidate')
        .sort()
    );
  });

  it('are the same for a payout recipient in money-service', () => {
    const web = '/api/wise/recipients/[id]/revalidate';
    expect(refusalsOf[web]).toEqual([RECIPIENT_REFUSAL]);
    expect(RECIPIENT_ROUTES.kind).toBe(kindOf[web]);
  });
});
