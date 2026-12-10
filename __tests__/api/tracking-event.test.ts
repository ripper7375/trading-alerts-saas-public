/**
 * @jest-environment node
 */
/**
 * TA-T3: POST /api/tracking/event. Without a current Accept and a visitor token it does nothing; it
 * takes only client events under a UUID; the Conversions API call runs after the response and only
 * when the database says it is due.
 */
const mockAfter: (() => unknown)[] = [];

jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (task: () => unknown) => {
    mockAfter.push(task);
  },
}));
jest.mock('@/lib/rate-limit', () => ({ checkRateLimit: jest.fn() }));
jest.mock('@/lib/auth/auth-throttle', () => ({
  clientIp: jest.fn(() => '203.0.113.7'),
}));
jest.mock('@/lib/auth/session', () => ({ getSession: jest.fn() }));
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }));
jest.mock('@/lib/tracking/server/marketing-db', () => ({
  recordEvent: jest.fn(),
  describeDbError: () => 'db error',
  isInvalidPayloadError: (error: { code?: string }) => error?.code === '22023',
}));
jest.mock('@/lib/tracking/server/capi', () => ({
  ...jest.requireActual('@/lib/tracking/server/capi'),
  sendAndMarkCapi: jest.fn(),
}));

import { createHash } from 'crypto';

import { NextRequest } from 'next/server';

import { EVENT_RATE_LIMIT, POST } from '@/app/api/tracking/event/route';
import { getSession } from '@/lib/auth/session';
import { middleware } from '@/middleware';
import { checkRateLimit } from '@/lib/rate-limit';
import { sendAndMarkCapi } from '@/lib/tracking/server/capi';
import { recordEvent } from '@/lib/tracking/server/marketing-db';
import { MAX_TRACKING_BODY_BYTES } from '@/lib/tracking/server/request';

const VISITOR = '3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44';
const EVENT_ID = '01939a1e-0000-7000-8000-000000000001';
const CONSENTED = `dt_consent=v1%3Aaccept; dt_vt=${VISITOR}`;

const BODY = {
  eventId: EVENT_ID,
  eventName: 'ViewContent',
  path: '/terminal-ads',
  landingPath: '/terminal-ads',
  locale: 'en-US',
  utm_source: 'meta',
};

function post(
  body: unknown = BODY,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest('http://localhost:3000/api/tracking/event', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: CONSENTED,
      'user-agent': 'UA/1.0',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function runAfter(): Promise<void> {
  for (const task of mockAfter.splice(0)) await task();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAfter.length = 0;
  (checkRateLimit as jest.Mock).mockResolvedValue({ success: true });
  (getSession as jest.Mock).mockResolvedValue(null);
  (recordEvent as jest.Mock).mockResolvedValue({
    eventCreated: true,
    capiDue: true,
    highIntentCrossed: false,
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('consent gate', () => {
  it.each([
    ['no cookie', ''],
    ['a rejection', `dt_consent=v1%3Areject; dt_vt=${VISITOR}`],
    ['an older version', `dt_consent=v0%3Aaccept; dt_vt=${VISITOR}`],
    ['no visitor token', 'dt_consent=v1%3Aaccept'],
    ['a malformed token', 'dt_consent=v1%3Aaccept; dt_vt=short'],
  ])('answers 204 and calls nothing with %s', async (_name, cookie) => {
    const response = await POST(post(BODY, { cookie }));
    await runAfter();

    expect(response.status).toBe(204);
    expect(recordEvent).not.toHaveBeenCalled();
    expect(sendAndMarkCapi).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
  });
});

describe('a consented view', () => {
  it('records it, then sends the same id to Meta after the response', async () => {
    const response = await POST(post(BODY, { 'x-vercel-ip-country': 'TH' }));

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        visitorToken: VISITOR,
        consentMarketing: true,
        consentVersion: 'v1',
        sourceDomain: 'davintrade.app',
        eventId: EVENT_ID,
        eventName: 'ViewContent',
        landingPath: '/terminal-ads',
        locale: 'en-US',
        countryCode: 'TH',
        utm_source: 'meta',
      })
    );
    expect(sendAndMarkCapi).not.toHaveBeenCalled();
    await runAfter();

    expect(sendAndMarkCapi).toHaveBeenCalledWith(
      {
        eventName: 'ViewContent',
        eventId: EVENT_ID,
        eventSourceUrl: 'http://localhost:3000/terminal-ads',
        clientIp: '203.0.113.7',
        userAgent: 'UA/1.0',
        fbp: undefined,
        fbc: undefined,
        externalIdHash: undefined,
        countryCode: 'TH',
      },
      VISITOR
    );
  });

  it('takes the identity from the server session, never from the body', async () => {
    (getSession as jest.Mock).mockResolvedValue({ user: { id: 'user-1' } });

    await POST(
      post({
        ...BODY,
        externalIdHash: 'f'.repeat(64),
        email: 'jane@example.com',
        valueUsd: 999,
      })
    );

    const payload = (recordEvent as jest.Mock).mock.calls[0][0];
    expect(payload.externalIdHash).toBe(
      createHash('sha256').update('user-1').digest('hex')
    );
    expect(payload).not.toHaveProperty('email');
    expect(payload).not.toHaveProperty('valueUsd');
  });

  it('sends nothing to Meta for a duplicate the database has already seen', async () => {
    (recordEvent as jest.Mock).mockResolvedValue({
      eventCreated: false,
      capiDue: false,
      highIntentCrossed: false,
    });

    expect((await POST(post())).status).toBe(204);
    await runAfter();
    expect(sendAndMarkCapi).not.toHaveBeenCalled();
  });

  it('sends nothing to Meta when no database is configured', async () => {
    (recordEvent as jest.Mock).mockResolvedValue(null);

    expect((await POST(post())).status).toBe(204);
    await runAfter();
    expect(sendAndMarkCapi).not.toHaveBeenCalled();
  });

  it('answers 400 when the database refuses the payload and 503 when it fails', async () => {
    (recordEvent as jest.Mock).mockRejectedValueOnce({ code: '22023' });
    expect((await POST(post())).status).toBe(400);

    (recordEvent as jest.Mock).mockRejectedValueOnce({ code: '08006' });
    expect((await POST(post())).status).toBe(503);
  });
});

describe('preview events', () => {
  it.each(['chat', 'sheet'])(
    'records PreviewEngaged with engagement %s',
    async (engagement) => {
      const response = await POST(
        post({ ...BODY, eventName: 'PreviewEngaged', engagement })
      );

      expect(response.status).toBe(204);
      expect(recordEvent).toHaveBeenCalledWith(
        expect.objectContaining({ eventName: 'PreviewEngaged', engagement })
      );
    }
  );

  it.each(['PreviewCompleted', 'SignupIntent'])(
    'records %s without an engagement and sends the same id to Meta',
    async (eventName) => {
      expect((await POST(post({ ...BODY, eventName }))).status).toBe(204);
      await runAfter();

      expect((recordEvent as jest.Mock).mock.calls[0][0]).not.toHaveProperty(
        'engagement'
      );
      expect(sendAndMarkCapi).toHaveBeenCalledWith(
        expect.objectContaining({ eventName, eventId: EVENT_ID }),
        VISITOR
      );
    }
  );

  it.each([
    ['PreviewEngaged without one', 'PreviewEngaged', undefined],
    ['PreviewEngaged with another one', 'PreviewEngaged', 'video'],
    ['ViewContent with one', 'ViewContent', 'chat'],
    ['SignupIntent with one', 'SignupIntent', 'sheet'],
  ])('refuses %s with 400', async (_name, eventName, engagement) => {
    const response = await POST(post({ ...BODY, eventName, engagement }));

    expect(response.status).toBe(400);
    expect(recordEvent).not.toHaveBeenCalled();
  });
});

describe('HighIntentVisitor', () => {
  const HIGH_INTENT_ID = 'HighIntent:session-1';

  it('is sent once under the database id, beside the event that crossed', async () => {
    (recordEvent as jest.Mock).mockResolvedValue({
      eventCreated: true,
      capiDue: true,
      highIntentCrossed: true,
      highIntentEventId: HIGH_INTENT_ID,
    });

    await POST(
      post(
        { ...BODY, eventName: 'SignupIntent' },
        { 'x-vercel-ip-country': 'TH' }
      )
    );
    expect(sendAndMarkCapi).not.toHaveBeenCalled();
    await runAfter();

    expect(sendAndMarkCapi).toHaveBeenCalledTimes(2);
    expect(sendAndMarkCapi).toHaveBeenCalledWith(
      {
        eventName: 'HighIntentVisitor',
        eventId: HIGH_INTENT_ID,
        eventSourceUrl: 'http://localhost:3000/terminal-ads',
        clientIp: '203.0.113.7',
        userAgent: 'UA/1.0',
        fbp: undefined,
        fbc: undefined,
        externalIdHash: undefined,
        countryCode: 'TH',
      },
      VISITOR
    );
  });

  it('is still sent when the event itself is not due', async () => {
    (recordEvent as jest.Mock).mockResolvedValue({
      eventCreated: false,
      capiDue: false,
      highIntentCrossed: true,
      highIntentEventId: HIGH_INTENT_ID,
    });

    await POST(post());
    await runAfter();

    expect(sendAndMarkCapi).toHaveBeenCalledTimes(1);
    expect(sendAndMarkCapi).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'HighIntentVisitor' }),
      VISITOR
    );
  });
});

describe('what a browser may not do', () => {
  it.each([
    'CompleteRegistration',
    'StartTrial',
    'Subscribe',
    'HighIntentVisitor',
    '',
  ])('refuses the event name %p with 400', async (eventName) => {
    const response = await POST(post({ ...BODY, eventName }));

    expect(response.status).toBe(400);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it('refuses to take a server event id', async () => {
    const response = await POST(
      post({ ...BODY, eventId: `CompleteRegistration:${'a'.repeat(64)}` })
    );

    expect(response.status).toBe(400);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['text that is not JSON', 'x'],
    ['an array', '[]'],
    [
      'a body over the cap',
      JSON.stringify({ ...BODY, pad: 'x'.repeat(MAX_TRACKING_BODY_BYTES) }),
    ],
  ])('refuses %s with 400', async (_name, body) => {
    expect((await POST(post(body))).status).toBe(400);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it('is rate-limited per address', async () => {
    (checkRateLimit as jest.Mock).mockResolvedValue({ success: false });

    const response = await POST(post());

    expect(checkRateLimit).toHaveBeenCalledWith(
      '203.0.113.7',
      EVENT_RATE_LIMIT
    );
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe(
      String(EVENT_RATE_LIMIT.windowSeconds)
    );
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it('is under the central CSRF check', async () => {
    const response = await middleware(
      post(BODY, { origin: 'https://evil.example', host: 'localhost:3000' })
    );

    expect(response.status).toBe(403);
  });
});
