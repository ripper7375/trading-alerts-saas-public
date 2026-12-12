/**
 * @jest-environment node
 */

const mockMode = jest.fn();
jest.mock('@/lib/offers/offer-config', () => ({
  __esModule: true,
  getOfferSendMode: () => mockMode(),
}));
const mockDispatch = jest.fn();
jest.mock('@/lib/offers/dispatch', () => ({
  __esModule: true,
  dispatchAutoOffers: () => mockDispatch(),
}));

import { NextRequest } from 'next/server';

import { GET, POST } from '@/app/api/cron/private-offer/route';

const call = (authorization?: string, method: 'GET' | 'POST' = 'GET') => {
  const request = new NextRequest(
    'https://example.test/api/cron/private-offer',
    {
      method,
      headers: authorization ? { authorization } : {},
    }
  );
  return method === 'GET' ? GET(request) : POST(request);
};

describe('/api/cron/private-offer', () => {
  const saved = {
    secret: process.env['CRON_SECRET'],
    flag: process.env['PRIVATE_OFFER_ENABLED'],
  };

  beforeEach(() => {
    mockMode.mockReset().mockResolvedValue('AUTO');
    mockDispatch.mockReset().mockResolvedValue({ status: 'NOBODY' });
    process.env['CRON_SECRET'] = 'test-cron-secret';
    process.env['PRIVATE_OFFER_ENABLED'] = 'true';
  });

  afterAll(() => {
    for (const [key, value] of [
      ['CRON_SECRET', saved.secret],
      ['PRIVATE_OFFER_ENABLED', saved.flag],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('is closed without the cron secret configured', async () => {
    delete process.env['CRON_SECRET'];
    expect((await call('Bearer anything')).status).toBe(503);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('refuses a caller without the secret', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong')).status).toBe(401);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('does nothing while the feature is off', async () => {
    delete process.env['PRIVATE_OFFER_ENABLED'];
    const response = await call('Bearer test-cron-secret');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'DISABLED' });
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('does nothing in MANUAL mode: the admin has chosen to send by hand', async () => {
    mockMode.mockResolvedValue('MANUAL');
    const response = await call('Bearer test-cron-secret');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'MANUAL_MODE' });
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('in AUTO mode sends, and reports how many, for either method', async () => {
    mockDispatch.mockResolvedValue({
      status: 'SENT',
      sent: 3,
      batchId: 'b1',
      priceUsd: 20,
      expiresAt: new Date('2026-12-19T05:00:00Z'),
    });
    for (const method of ['GET', 'POST'] as const) {
      const response = await call('Bearer test-cron-secret', method);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        status: 'SENT',
        sent: 3,
        batchId: 'b1',
        priceUsd: 20,
        expiresAt: '2026-12-19T05:00:00.000Z',
      });
    }
  });

  it('in AUTO mode with nobody eligible reports NOBODY', async () => {
    const response = await call('Bearer test-cron-secret');
    await expect(response.json()).resolves.toEqual({ status: 'NOBODY' });
  });

  it('a failed run is a 503, so it shows in the cron log and is not mistaken for a quiet day', async () => {
    mockDispatch.mockRejectedValue(new Error('db down'));
    const response = await call('Bearer test-cron-secret');
    expect(response.status).toBe(503);
  });
});
