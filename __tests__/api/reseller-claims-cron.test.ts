/**
 * @jest-environment node
 */

/**
 * /api/cron/reseller-claims: the daily safety net that activates paid, claimed codes.
 */

const mockDue = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/reseller/activation', () => ({
  activateDueClaims: (...a: unknown[]) => mockDue(...a),
}));

import { readFileSync } from 'fs';
import { resolve } from 'path';
import { NextRequest } from 'next/server';

import { GET } from '@/app/api/cron/reseller-claims/route';

const call = (authorization?: string) =>
  GET(
    new NextRequest('http://localhost/api/cron/reseller-claims', {
      headers: authorization ? { authorization } : {},
    })
  );

const previous = process.env['CRON_SECRET'];
beforeEach(() => {
  jest.resetAllMocks();
  process.env['CRON_SECRET'] = 'test-cron-secret';
  mockDue.mockResolvedValue({ activated: 2, blocked: 1 });
});
afterAll(() => {
  process.env['CRON_SECRET'] = previous;
});

describe('/api/cron/reseller-claims', () => {
  it('answers 503 without CRON_SECRET and 401 with a wrong one', async () => {
    delete process.env['CRON_SECRET'];
    expect((await call()).status).toBe(503);
    process.env['CRON_SECRET'] = 'test-cron-secret';
    expect((await call('Bearer nope')).status).toBe(401);
    expect(mockDue).not.toHaveBeenCalled();
  });

  it('answers 200 with the activation counts', async () => {
    const response = await call('Bearer test-cron-secret');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ activated: 2, blocked: 1 });
  });

  it('is scheduled after the 10:00 ICT batch', () => {
    const config = JSON.parse(
      readFileSync(resolve(__dirname, '..', '..', 'vercel.json'), 'utf8')
    ) as { crons: Array<{ path: string; schedule: string }> };
    expect(config.crons).toContainEqual({
      path: '/api/cron/reseller-claims',
      schedule: '15 3 * * *',
    });
  });
});
