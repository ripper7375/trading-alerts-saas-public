/**
 * @jest-environment node
 */
/**
 * TA-T3: POST /api/tracking/identify links a consented, signed-in visitor by SHA-256 of the user id
 * and reports CompleteRegistration only for an account younger than 24 hours.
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
  getSession: jest.fn(),
  requireAuth: jest.fn(),
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: { user: { findUnique: jest.fn() } },
}));
jest.mock('@/lib/tracking/server/marketing-db', () => ({
  isMarketingDbConfigured: jest.fn(),
  recordConsent: jest.fn(),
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

import { POST } from '@/app/api/tracking/identify/route';
import { requireAuth } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { checkRateLimit } from '@/lib/rate-limit';
import { sendAndMarkCapi } from '@/lib/tracking/server/capi';
import {
  isMarketingDbConfigured,
  recordConsent,
  recordEvent,
} from '@/lib/tracking/server/marketing-db';

const VISITOR = '3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44';
const HASH = createHash('sha256').update('user-1').digest('hex');
const HOUR = 60 * 60 * 1000;
const findUnique = prisma.user.findUnique as jest.Mock;

function post(
  cookie = `dt_consent=v1%3Aaccept; dt_vt=${VISITOR}`
): NextRequest {
  return new NextRequest('http://localhost:3000/api/tracking/identify', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      path: '/dashboard',
      landingPath: '/terminal-ads',
      locale: 'en-US',
    }),
  });
}

async function runAfter(): Promise<void> {
  for (const task of mockAfter.splice(0)) await task();
}

function account(ageMs: number): void {
  findUnique.mockResolvedValue({
    id: 'user-1',
    email: 'Jane@Example.com',
    createdAt: new Date(Date.now() - ageMs),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAfter.length = 0;
  (checkRateLimit as jest.Mock).mockResolvedValue({ success: true });
  (requireAuth as jest.Mock).mockResolvedValue({ user: { id: 'user-1' } });
  (isMarketingDbConfigured as jest.Mock).mockReturnValue(true);
  (recordEvent as jest.Mock).mockResolvedValue({ capiDue: true });
  account(HOUR);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

it('refuses a signed-out caller with 401', async () => {
  (requireAuth as jest.Mock).mockRejectedValue(new Error('no session'));

  const response = await POST(post());

  expect(response.status).toBe(401);
  expect(findUnique).not.toHaveBeenCalled();
  expect(recordConsent).not.toHaveBeenCalled();
});

it.each([
  '',
  `dt_consent=v1%3Areject; dt_vt=${VISITOR}`,
  'dt_consent=v1%3Aaccept',
])('does nothing without consent (%p)', async (cookie) => {
  const response = await POST(post(cookie));

  expect(response.status).toBe(204);
  expect(findUnique).not.toHaveBeenCalled();
  expect(recordConsent).not.toHaveBeenCalled();
});

it('does not read the user when no marketing database is configured', async () => {
  (isMarketingDbConfigured as jest.Mock).mockReturnValue(false);

  expect((await POST(post())).status).toBe(204);
  expect(findUnique).not.toHaveBeenCalled();
});

it('links the hash and reports the registration of a new account', async () => {
  const response = await POST(post());

  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
  expect(findUnique).toHaveBeenCalledWith({
    where: { id: 'user-1' },
    select: { id: true, email: true, createdAt: true },
  });
  expect(recordConsent).toHaveBeenCalledWith(
    expect.objectContaining({ visitorToken: VISITOR, externalIdHash: HASH })
  );
  expect(recordEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      eventId: `CompleteRegistration:${HASH}`,
      eventName: 'CompleteRegistration',
      externalIdHash: HASH,
    })
  );
  // no address and no raw id ever reaches the marketing database
  const written = JSON.stringify([
    (recordConsent as jest.Mock).mock.calls,
    (recordEvent as jest.Mock).mock.calls,
  ]);
  expect(written.toLowerCase()).not.toContain('jane');
  expect(written).not.toContain('user-1');

  await runAfter();
  expect(sendAndMarkCapi).toHaveBeenCalledWith(
    expect.objectContaining({
      eventName: 'CompleteRegistration',
      eventId: `CompleteRegistration:${HASH}`,
      externalIdHash: HASH,
      email: 'Jane@Example.com',
      eventSourceUrl: 'http://localhost:3000/dashboard',
    }),
    VISITOR
  );
});

it.each([24 * HOUR, 400 * 24 * HOUR])(
  'only links an account %i ms old',
  async (age) => {
    account(age);

    expect((await POST(post())).status).toBe(204);
    await runAfter();

    expect(recordConsent).toHaveBeenCalled();
    expect(recordEvent).not.toHaveBeenCalled();
    expect(sendAndMarkCapi).not.toHaveBeenCalled();
  }
);

it('does not report the same registration twice', async () => {
  (recordEvent as jest.Mock).mockResolvedValue({ capiDue: false });

  await POST(post());
  await runAfter();

  expect(sendAndMarkCapi).not.toHaveBeenCalled();
});

it('answers 503 when the database fails, so the browser tries again', async () => {
  (recordConsent as jest.Mock).mockRejectedValueOnce({ code: '08006' });

  expect((await POST(post())).status).toBe(503);
});

it('is rate-limited', async () => {
  (checkRateLimit as jest.Mock).mockResolvedValue({ success: false });

  expect((await POST(post())).status).toBe(429);
  expect(requireAuth).not.toHaveBeenCalled();
});
