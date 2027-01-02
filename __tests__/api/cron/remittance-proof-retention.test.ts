/**
 * @jest-environment node
 */

/** The retention cron route (Remittance Agent M4c): CRON_SECRET, and a failed run is not a 200. */

const mockRun = jest.fn();
jest.mock('@/lib/remittance/proof-retention', () => ({
  runProofRetention: (...a: unknown[]) => mockRun(...a),
}));

import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';

import { GET, POST } from '@/app/api/cron/remittance-proof-retention/route';

const PATH = '/api/cron/remittance-proof-retention';
const call = (authorization?: string) =>
  new NextRequest(`http://localhost${PATH}`, {
    headers: authorization ? { authorization } : {},
  });

const previous = process.env['CRON_SECRET'];
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  process.env['CRON_SECRET'] = 'cron-test-secret';
  mockRun.mockResolvedValue({ status: 'DONE', deleted: 3, failed: 0 });
});
afterAll(() => {
  process.env['CRON_SECRET'] = previous;
});

it('is scheduled in vercel.json', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
    crons: Array<{ path: string }>;
  };
  expect(config.crons.map((cron) => cron.path)).toContain(PATH);
});

it.each([undefined, 'Bearer wrong', 'cron-test-secret'])(
  'refuses %s',
  async (authorization) => {
    expect((await GET(call(authorization))).status).toBe(401);
    expect(mockRun).not.toHaveBeenCalled();
  }
);

it('is closed without a configured secret', async () => {
  delete process.env['CRON_SECRET'];

  expect((await GET(call('Bearer '))).status).toBe(503);
  expect(mockRun).not.toHaveBeenCalled();
});

it.each([
  ['GET', GET],
  ['POST', POST],
])('runs on %s with the secret, uncached', async (_m, handler) => {
  const response = await handler(call('Bearer cron-test-secret'));

  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  await expect(response.json()).resolves.toEqual({
    status: 'DONE',
    deleted: 3,
    failed: 0,
  });
});

it('answers 503 when a file was not deleted, and when the run fails', async () => {
  mockRun.mockResolvedValueOnce({ status: 'DONE', deleted: 0, failed: 1 });
  expect((await GET(call('Bearer cron-test-secret'))).status).toBe(503);

  mockRun.mockRejectedValueOnce(new Error('database down'));
  expect((await GET(call('Bearer cron-test-secret'))).status).toBe(503);
});
