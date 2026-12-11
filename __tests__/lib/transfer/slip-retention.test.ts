/**
 * @jest-environment node
 */

/**
 * WP-B6 (decision D12): a payment slip is personal data. Its image is deleted
 * 90 days after the order was decided; the order record stays, and so does the
 * slip's hash, so the same image still cannot pay a second order.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

import { NextRequest } from 'next/server';

import { GET } from '@/app/api/cron/slip-retention/route';
import { deleteExpiredSlips } from '@/lib/transfer/slip-retention';

const mockFindMany = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    transferOrder: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
    },
  },
}));
jest.mock('@/lib/storage/r2', () => ({
  deleteObject: (...args: unknown[]) => mockDelete(...args),
}));

const NOW = new Date('2027-03-15T00:00:00.000Z');
const NINETY_DAYS_AGO = new Date('2026-12-15T00:00:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockUpdate.mockResolvedValue({});
  mockDelete.mockResolvedValue(undefined);
});

describe('deleteExpiredSlips', () => {
  it('looks only at orders decided 90 days ago or more that still hold an image', async () => {
    await deleteExpiredSlips(NOW);
    expect(mockFindMany).toHaveBeenCalledWith({
      where: {
        slipKey: { not: null },
        status: { in: ['APPROVED', 'REJECTED', 'REFUNDED'] },
        updatedAt: { lte: NINETY_DAYS_AGO },
      },
      select: { id: true, slipKey: true },
      take: 200,
    });
  });

  it('deletes the image, then forgets its key and nothing else', async () => {
    mockFindMany.mockResolvedValue([{ id: 'o1', slipKey: 'slips/o1.png' }]);
    await expect(deleteExpiredSlips(NOW)).resolves.toEqual({
      deleted: 1,
      failed: 0,
    });
    expect(mockDelete).toHaveBeenCalledWith('slips/o1.png');
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'o1' },
      data: { slipKey: null },
    });
  });

  it('keeps the key when storage refuses, so the next run tries again', async () => {
    mockFindMany.mockResolvedValue([
      { id: 'o1', slipKey: 'a' },
      { id: 'o2', slipKey: 'b' },
    ]);
    mockDelete.mockRejectedValueOnce(new Error('storage is away'));

    await expect(deleteExpiredSlips(NOW)).resolves.toEqual({
      deleted: 1,
      failed: 1,
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'o2' },
      data: { slipKey: null },
    });
  });
});

describe('GET /api/cron/slip-retention', () => {
  const saved = process.env['CRON_SECRET'];
  afterAll(() => {
    process.env['CRON_SECRET'] = saved;
  });

  const call = (authorization?: string): Promise<Response> =>
    GET(
      new NextRequest('https://app.example.test/api/cron/slip-retention', {
        headers: authorization ? { authorization } : {},
      })
    );

  it('refuses without the secret, and deletes nothing', async () => {
    process.env['CRON_SECRET'] = 'a-cron-secret';
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong-secret')).status).toBe(401);
    delete process.env['CRON_SECRET'];
    expect((await call('Bearer ')).status).toBe(503);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('runs with it', async () => {
    process.env['CRON_SECRET'] = 'a-cron-secret';
    const response = await call('Bearer a-cron-secret');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ deleted: 0, failed: 0 });
  });

  it('is scheduled daily', () => {
    const { crons } = JSON.parse(
      readFileSync(resolve(__dirname, '../../../vercel.json'), 'utf8')
    ) as { crons: Array<{ path: string; schedule: string }> };
    expect(crons).toContainEqual({
      path: '/api/cron/slip-retention',
      schedule: '47 3 * * *',
    });
  });
});
