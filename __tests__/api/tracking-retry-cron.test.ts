/**
 * @jest-environment node
 */
/**
 * TA-T3: the retry cron answers only to `Bearer CRON_SECRET`. The queue rules (5 attempts, 7 days,
 * withdrawal) are tested with the sender in `__tests__/lib/tracking/server/capi.test.ts`.
 */
jest.mock('@/lib/tracking/server/capi', () => ({
  drainCapiRetries: jest.fn(),
}));

import fs from 'fs';
import path from 'path';

import { NextRequest } from 'next/server';

import { GET, POST } from '@/app/api/cron/tracking-retry/route';
import { drainCapiRetries } from '@/lib/tracking/server/capi';

const env = process.env as Record<string, string | undefined>;
const original = env['CRON_SECRET'];

function request(authorization?: string, method = 'GET'): NextRequest {
  return new NextRequest('http://localhost:3000/api/cron/tracking-retry', {
    method,
    headers: authorization ? { authorization } : {},
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  env['CRON_SECRET'] = 'cron-test-secret';
  (drainCapiRetries as jest.Mock).mockResolvedValue({
    sent: 1,
    failed: 0,
    skipped: 0,
    expired: 0,
  });
});

afterAll(() => {
  env['CRON_SECRET'] = original;
});

it.each([
  undefined,
  'Bearer wrong',
  'Bearer cron-test-secreT',
  'cron-test-secret',
])('refuses %p with 401', async (authorization) => {
  expect((await GET(request(authorization))).status).toBe(401);
  expect(drainCapiRetries).not.toHaveBeenCalled();
});

it('answers 503 without a configured secret', async () => {
  delete env['CRON_SECRET'];

  expect((await GET(request('Bearer '))).status).toBe(503);
  expect(drainCapiRetries).not.toHaveBeenCalled();
});

it.each([
  ['GET', GET],
  ['POST', POST],
])('drains the queue on %s', async (method, handler) => {
  const response = await handler(request('Bearer cron-test-secret', method));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    sent: 1,
    failed: 0,
    skipped: 0,
    expired: 0,
  });
  expect(response.headers.get('cache-control')).toBe('no-store');
});

it('answers 503 when the queue cannot be read', async () => {
  (drainCapiRetries as jest.Mock).mockRejectedValue(new Error('redis down'));

  expect((await GET(request('Bearer cron-test-secret'))).status).toBe(503);
});

it('is scheduled once a day, which every Vercel plan allows', () => {
  const { crons } = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')
  );

  expect(crons).toContainEqual({
    path: '/api/cron/tracking-retry',
    schedule: expect.stringMatching(/^\d+ \d+ \* \* \*$/),
  });
});
