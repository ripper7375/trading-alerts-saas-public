/**
 * @jest-environment node
 */

/** /api/cron/reseller-queue-digest: the admin's daily list of payments and waiting buyers. */

const mockDigest = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/reseller/claim-jobs', () => ({
  queueAdminDigest: (...a: unknown[]) => mockDigest(...a),
}));

import { readFileSync } from 'fs';
import { resolve } from 'path';
import { NextRequest } from 'next/server';

import { GET } from '@/app/api/cron/reseller-queue-digest/route';

const call = (authorization?: string) =>
  GET(
    new NextRequest('http://localhost/api/cron/reseller-queue-digest', {
      headers: authorization ? { authorization } : {},
    })
  );

const previous = process.env['CRON_SECRET'];
beforeEach(() => {
  jest.resetAllMocks();
  process.env['CRON_SECRET'] = 'test-cron-secret';
  mockDigest.mockResolvedValue({ queued: 1 });
});
afterAll(() => {
  process.env['CRON_SECRET'] = previous;
});

describe('/api/cron/reseller-queue-digest', () => {
  it('answers 503 without CRON_SECRET and 401 with a wrong one', async () => {
    delete process.env['CRON_SECRET'];
    expect((await call()).status).toBe(503);
    process.env['CRON_SECRET'] = 'test-cron-secret';
    expect((await call('Bearer nope')).status).toBe(401);
    expect(mockDigest).not.toHaveBeenCalled();
  });

  it('answers 200 with the queued count, and 503 when the job fails', async () => {
    const response = await call('Bearer test-cron-secret');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ queued: 1 });
    mockDigest.mockRejectedValue(new Error('db down'));
    expect((await call('Bearer test-cron-secret')).status).toBe(503);
  });

  it('is scheduled at about 09:00 ICT', () => {
    const config = JSON.parse(
      readFileSync(resolve(__dirname, '..', '..', 'vercel.json'), 'utf8')
    ) as { crons: Array<{ path: string; schedule: string }> };
    expect(config.crons).toContainEqual({
      path: '/api/cron/reseller-queue-digest',
      schedule: '5 2 * * *',
    });
  });
});
