/**
 * @jest-environment node
 */
/**
 * TA-T4: POST /api/tracking/trial. StartTrial is recorded only when the server itself finds a running
 * trial (the row says TRIALING, or says ACTIVE while Stripe says trialing). It reads billing and
 * writes none of it.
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
jest.mock('@/lib/auth/session', () => ({
  requireAuth: jest.fn(),
  getSession: jest.fn(),
}));
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn(), update: jest.fn() },
    subscription: {
      findUnique: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
  },
}));
jest.mock('@/lib/stripe/stripe', () => ({ getSubscription: jest.fn() }));
jest.mock('@/lib/tracking/server/marketing-db', () => ({
  isMarketingDbConfigured: jest.fn(),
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

import { POST, TRIAL_RATE_LIMIT } from '@/app/api/tracking/trial/route';
import { requireAuth } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { middleware } from '@/middleware';
import { checkRateLimit } from '@/lib/rate-limit';
import { getSubscription } from '@/lib/stripe/stripe';
import { sendAndMarkCapi } from '@/lib/tracking/server/capi';
import {
  isMarketingDbConfigured,
  recordEvent,
} from '@/lib/tracking/server/marketing-db';

const VISITOR = '3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44';
const CONSENTED = `dt_consent=v1%3Aaccept; dt_vt=${VISITOR}`;
const sha = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

const BODY = {
  path: '/upgrade/success',
  landingPath: '/upgrade/success',
  locale: 'en-US',
};

const TRIALING = {
  id: 'sub-row-1',
  status: 'TRIALING',
  stripeSubscriptionId: 'sub_stripe_1',
  amountUsd: 29,
  planType: 'MONTHLY',
};

const findSubscription = prisma.subscription.findUnique as jest.Mock;
const findUser = prisma.user.findUnique as jest.Mock;

function post(
  body: unknown = BODY,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest('http://localhost:3000/api/tracking/trial', {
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

async function expectNothing(response: Response): Promise<void> {
  await runAfter();
  expect(response.status).toBe(204);
  expect(recordEvent).not.toHaveBeenCalled();
  expect(sendAndMarkCapi).not.toHaveBeenCalled();
}

function expectNoBillingWrite(): void {
  expect(prisma.user.update).not.toHaveBeenCalled();
  expect(prisma.subscription.update).not.toHaveBeenCalled();
  expect(prisma.subscription.upsert).not.toHaveBeenCalled();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAfter.length = 0;
  (checkRateLimit as jest.Mock).mockResolvedValue({ success: true });
  (requireAuth as jest.Mock).mockResolvedValue({ user: { id: 'user-1' } });
  (isMarketingDbConfigured as jest.Mock).mockReturnValue(true);
  findSubscription.mockResolvedValue(TRIALING);
  findUser.mockResolvedValue({ id: 'user-1', email: 'Jane@Example.com' });
  (recordEvent as jest.Mock).mockResolvedValue({
    eventCreated: true,
    capiDue: true,
    highIntentCrossed: false,
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('before billing is read', () => {
  it('is 401 signed out', async () => {
    (requireAuth as jest.Mock).mockRejectedValue(new Error('no session'));

    const response = await POST(post());

    expect(response.status).toBe(401);
    expect(findSubscription).not.toHaveBeenCalled();
  });

  it.each([
    ['without consent', ''],
    ['after a rejection', `dt_consent=v1%3Areject; dt_vt=${VISITOR}`],
    ['without a visitor token', 'dt_consent=v1%3Aaccept'],
  ])('does nothing %s', async (_name, cookie) => {
    await expectNothing(await POST(post(BODY, { cookie })));
    expect(findSubscription).not.toHaveBeenCalled();
    expect(getSubscription).not.toHaveBeenCalled();
  });

  it('does nothing without a marketing database', async () => {
    (isMarketingDbConfigured as jest.Mock).mockReturnValue(false);

    await expectNothing(await POST(post()));
    expect(findSubscription).not.toHaveBeenCalled();
  });

  it('refuses a body that is not an object', async () => {
    expect((await POST(post('[]'))).status).toBe(400);
    expect(findSubscription).not.toHaveBeenCalled();
  });

  it('is rate-limited per address', async () => {
    (checkRateLimit as jest.Mock).mockResolvedValue({ success: false });

    const response = await POST(post());

    expect(response.status).toBe(429);
    expect(checkRateLimit).toHaveBeenCalledWith(
      '203.0.113.7',
      TRIAL_RATE_LIMIT
    );
    expect(requireAuth).not.toHaveBeenCalled();
  });

  it('is under the central CSRF check', async () => {
    const response = await middleware(
      post(BODY, { origin: 'https://evil.example', host: 'localhost:3000' })
    );

    expect(response.status).toBe(403);
  });
});

describe('what is not a trial', () => {
  it('no subscription (a FREE account)', async () => {
    findSubscription.mockResolvedValue(null);
    await expectNothing(await POST(post()));
  });

  it.each(['CANCELED', 'PAST_DUE', 'UNPAID', 'INCOMPLETE'])(
    'a %s subscription',
    async (status) => {
      findSubscription.mockResolvedValue({ ...TRIALING, status });
      await expectNothing(await POST(post()));
      expect(getSubscription).not.toHaveBeenCalled();
    }
  );

  it.each(['ACTIVE', 'TRIALING'])(
    'a dLocal 3-day prepaid plan, even %s',
    async (status) => {
      findSubscription.mockResolvedValue({
        ...TRIALING,
        status,
        planType: 'THREE_DAY',
        stripeSubscriptionId: null,
      });
      await expectNothing(await POST(post()));
      expect(getSubscription).not.toHaveBeenCalled();
    }
  );

  it('an ACTIVE dLocal plan', async () => {
    findSubscription.mockResolvedValue({
      ...TRIALING,
      status: 'ACTIVE',
      stripeSubscriptionId: null,
    });
    await expectNothing(await POST(post()));
    expect(getSubscription).not.toHaveBeenCalled();
  });

  it('an ACTIVE subscription Stripe also calls active', async () => {
    findSubscription.mockResolvedValue({ ...TRIALING, status: 'ACTIVE' });
    (getSubscription as jest.Mock).mockResolvedValue({ status: 'active' });

    await expectNothing(await POST(post()));
    expect(getSubscription).toHaveBeenCalledWith('sub_stripe_1');
  });

  it('an ACTIVE subscription when Stripe cannot answer', async () => {
    findSubscription.mockResolvedValue({ ...TRIALING, status: 'ACTIVE' });
    (getSubscription as jest.Mock).mockRejectedValue(new Error('stripe down'));

    await expectNothing(await POST(post()));
  });

  it('anything the browser says about itself', async () => {
    findSubscription.mockResolvedValue(null);

    await expectNothing(
      await POST(post({ ...BODY, status: 'TRIALING', upgrade: 'success' }))
    );
  });
});

describe('a running trial', () => {
  const EVENT_ID = `StartTrial:${sha('sub_stripe_1')}`;

  it('is recorded, answered to the browser and sent to Meta with the hashed address', async () => {
    const response = await POST(post(BODY, { 'x-vercel-ip-country': 'TH' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    // a free trial is not revenue: the browser is given no amount to repeat
    expect(await response.json()).toEqual({
      tracked: true,
      eventId: EVENT_ID,
    });
    expect(findSubscription).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: {
        id: true,
        status: true,
        stripeSubscriptionId: true,
        planType: true,
      },
    });
    expect(findUser).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, email: true },
    });
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        visitorToken: VISITOR,
        externalIdHash: sha('user-1'),
        eventId: EVENT_ID,
        eventName: 'StartTrial',
        valueUsd: 0,
        currency: 'USD',
        countryCode: 'TH',
      })
    );
    const payload = JSON.stringify((recordEvent as jest.Mock).mock.calls[0][0]);
    expect(payload.toLowerCase()).not.toContain('jane@example.com');
    expect(payload).not.toContain('sub_stripe_1');
    expect(getSubscription).not.toHaveBeenCalled();

    expect(sendAndMarkCapi).not.toHaveBeenCalled();
    await runAfter();
    expect(sendAndMarkCapi).toHaveBeenCalledWith(
      {
        eventName: 'StartTrial',
        eventId: EVENT_ID,
        eventSourceUrl: 'http://localhost:3000/upgrade/success',
        clientIp: '203.0.113.7',
        userAgent: 'UA/1.0',
        fbp: undefined,
        fbc: undefined,
        externalIdHash: sha('user-1'),
        email: 'Jane@Example.com',
        countryCode: 'TH',
      },
      VISITOR
    );
    expectNoBillingWrite();
  });

  it('counts when the row still says ACTIVE and Stripe says trialing', async () => {
    findSubscription.mockResolvedValue({ ...TRIALING, status: 'ACTIVE' });
    (getSubscription as jest.Mock).mockResolvedValue({ status: 'trialing' });

    const response = await POST(post());

    expect(response.status).toBe(200);
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: EVENT_ID })
    );
    expectNoBillingWrite();
  });

  it('takes its id from the row when there is no Stripe id', async () => {
    findSubscription.mockResolvedValue({
      ...TRIALING,
      stripeSubscriptionId: null,
    });

    const response = await POST(post());

    const eventId = `StartTrial:${sha('sub-row-1')}`;
    expect(await response.json()).toEqual({ tracked: true, eventId });
  });

  it('answers 204 the second time, so the Pixel does not repeat it', async () => {
    (recordEvent as jest.Mock).mockResolvedValue({
      eventCreated: false,
      capiDue: false,
      highIntentCrossed: false,
    });

    const response = await POST(post());
    await runAfter();

    expect(response.status).toBe(204);
    expect(sendAndMarkCapi).not.toHaveBeenCalled();
  });

  it('retries a failed Meta send without answering the browser again', async () => {
    (recordEvent as jest.Mock).mockResolvedValue({
      eventCreated: false,
      capiDue: true,
      highIntentCrossed: false,
    });

    expect((await POST(post())).status).toBe(204);
    await runAfter();
    expect(sendAndMarkCapi).toHaveBeenCalledTimes(1);
  });

  it('answers 503 when a database fails', async () => {
    (recordEvent as jest.Mock).mockRejectedValue({ code: '08006' });
    expect((await POST(post())).status).toBe(503);

    findSubscription.mockRejectedValue(new Error('prisma'));
    expect((await POST(post())).status).toBe(503);
  });
});
