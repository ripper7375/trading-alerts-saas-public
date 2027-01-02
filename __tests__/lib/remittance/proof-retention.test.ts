/**
 * @jest-environment node
 */

/**
 * Deleting old payment proofs (Remittance Agent M4c): nothing without the setting or the storage,
 * the file goes before its key, and a refused delete keeps the key for the next run. The query
 * itself is proved against PostgreSQL in proof-retention.pg.spec.ts.
 */

jest.mock('server-only', () => ({}));

const mockSettings = jest.fn();
jest.mock('@/lib/remittance/config', () => ({
  getRemittanceSettings: (...a: unknown[]) => mockSettings(...a),
}));

const mockFindMany = jest.fn();
const mockUpdateMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    remittancePaymentProof: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      updateMany: (...a: unknown[]) => mockUpdateMany(...a),
    },
  },
}));

const mockDelete = jest.fn();
const mockConfigured = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  deleteObject: (...a: unknown[]) => mockDelete(...a),
  remittanceStorageConfigured: () => mockConfigured(),
}));

import { runProofRetention } from '@/lib/remittance/proof-retention';

const NOW = new Date('2027-06-01T00:00:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockSettings.mockResolvedValue({ proofRetentionDays: { value: 90 } });
  mockConfigured.mockReturnValue(true);
  mockFindMany.mockResolvedValue([
    { id: 'p1', r2Key: 'remittance-proofs/2027-01/o1/a.png' },
    { id: 'p2', r2Key: 'remittance-proofs/2027-01/o2/b.pdf' },
  ]);
});

it('deletes nothing while the retention setting is unset', async () => {
  mockSettings.mockResolvedValue({ proofRetentionDays: { value: null } });

  await expect(runProofRetention(NOW)).resolves.toEqual({
    status: 'RETENTION_UNSET',
  });
  expect(mockFindMany).not.toHaveBeenCalled();
  expect(mockDelete).not.toHaveBeenCalled();
});

it('deletes nothing without the remittance store', async () => {
  mockConfigured.mockReturnValue(false);

  await expect(runProofRetention(NOW)).resolves.toEqual({
    status: 'STORAGE_UNSET',
  });
  expect(mockDelete).not.toHaveBeenCalled();
});

it('asks for final decisions older than the setting, with no open dispute', async () => {
  await runProofRetention(NOW);

  const cutoff = new Date('2027-03-03T00:00:00.000Z');
  expect(mockFindMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        r2Key: { not: null },
        order: {
          OR: [
            { status: 'CONFIRMED', confirmedAt: { lte: cutoff } },
            { status: 'REJECTED', updatedAt: { lte: cutoff } },
            { status: 'APPEAL_REVOKED', updatedAt: { lte: cutoff } },
          ],
          AND: [
            {
              OR: [
                { appealDeadlineAt: null },
                { appealDeadlineAt: { lte: NOW } },
              ],
            },
          ],
          appeals: {
            none: {
              status: {
                in: ['OPEN', 'UNDER_INVESTIGATION', 'FROZEN_INCONCLUSIVE'],
              },
            },
          },
        },
      },
      take: 200,
    })
  );
});

it('deletes the file in the remittance store, then clears only its key', async () => {
  await expect(runProofRetention(NOW)).resolves.toEqual({
    status: 'DONE',
    deleted: 2,
    failed: 0,
  });

  expect(mockDelete).toHaveBeenNthCalledWith(
    1,
    'remittance-proofs/2027-01/o1/a.png',
    { store: 'remittance' }
  );
  expect(mockUpdateMany).toHaveBeenNthCalledWith(1, {
    where: { id: 'p1', r2Key: 'remittance-proofs/2027-01/o1/a.png' },
    data: { r2Key: null },
  });
  expect(mockDelete.mock.invocationCallOrder[0]!).toBeLessThan(
    mockUpdateMany.mock.invocationCallOrder[0]!
  );
});

it('keeps the key of a file that was not deleted, and goes on', async () => {
  mockDelete.mockRejectedValueOnce(new Error('denied'));

  await expect(runProofRetention(NOW)).resolves.toEqual({
    status: 'DONE',
    deleted: 1,
    failed: 1,
  });
  expect(mockUpdateMany).toHaveBeenCalledTimes(1);
  expect(mockUpdateMany.mock.calls[0]![0].where.id).toBe('p2');
});
