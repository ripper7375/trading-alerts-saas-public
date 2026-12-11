/**
 * @jest-environment node
 */

jest.mock('@/lib/admin/analytics/threshold-alerts', () => ({
  runThresholdAlert: jest.fn(),
}));

import { NextRequest } from 'next/server';

import { GET } from '@/app/api/cron/tax-threshold/route';
import { runThresholdAlert } from '@/lib/admin/analytics/threshold-alerts';

const run = runThresholdAlert as unknown as jest.Mock;

const call = (authorization?: string) =>
  GET(
    new NextRequest('https://example.test/api/cron/tax-threshold', {
      headers: authorization ? { authorization } : {},
    })
  );

describe('/api/cron/tax-threshold', () => {
  const saved = process.env['CRON_SECRET'];

  beforeEach(() => {
    run.mockReset().mockResolvedValue({ status: 'NOTHING_NEW' });
    process.env['CRON_SECRET'] = 'test-cron-secret';
  });

  afterAll(() => {
    if (saved === undefined) delete process.env['CRON_SECRET'];
    else process.env['CRON_SECRET'] = saved;
  });

  it('is closed without the cron secret configured', async () => {
    delete process.env['CRON_SECRET'];

    expect((await call('Bearer anything')).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses a caller without the secret', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong')).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it('runs the check for the scheduler', async () => {
    const response = await call('Bearer test-cron-secret');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'NOTHING_NEW' });
  });

  it.each(['NOT_CONFIGURED', 'SEND_FAILED'])(
    'reports %s as a failed run, so it shows in the cron log',
    async (status) => {
      run.mockResolvedValue({ status });

      expect((await call('Bearer test-cron-secret')).status).toBe(503);
    }
  );

  it('answers 503 without details when the check breaks', async () => {
    run.mockRejectedValue(new Error('database down'));

    const response = await call('Bearer test-cron-secret');

    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('database');
  });
});
