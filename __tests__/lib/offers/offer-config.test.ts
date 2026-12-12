/**
 * @jest-environment node
 */

const mockFindUnique = jest.fn();
const mockUpsert = jest.fn();
const mockHistoryCreate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    systemConfig: {
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      upsert: (...a: unknown[]) => mockUpsert(...a),
    },
    systemConfigHistory: {
      create: (...a: unknown[]) => mockHistoryCreate(...a),
    },
  },
}));

import {
  getAutoValidDays,
  getOfferPriceUsd,
  getOfferSendMode,
  saveOfferSetting,
} from '@/lib/offers/offer-config';

const valueOf = (value: string | null): void => {
  mockFindUnique.mockResolvedValue(value === null ? null : { value });
};

beforeEach(() => {
  jest.resetAllMocks();
});

describe('getOfferSendMode', () => {
  it('is AUTO only for the exact stored value AUTO', async () => {
    valueOf('AUTO');
    await expect(getOfferSendMode()).resolves.toBe('AUTO');
  });

  it.each([null, 'MANUAL', 'auto', 'Auto', '', 'ON'])(
    'is MANUAL for %p: nothing is ever sent by surprise',
    async (stored) => {
      valueOf(stored);
      await expect(getOfferSendMode()).resolves.toBe('MANUAL');
    }
  );

  it('is MANUAL when the database cannot be read', async () => {
    mockFindUnique.mockRejectedValue(new Error('down'));
    await expect(getOfferSendMode()).resolves.toBe('MANUAL');
  });
});

describe('getAutoValidDays', () => {
  it.each([
    ['5', 5],
    ['14', 14],
    ['99', 14], // capped: the offer must end before the next run
    ['0', 7],
    ['-3', 7],
    ['abc', 7],
    [null, 7],
  ])('stored %p gives %p days', async (stored, expected) => {
    valueOf(stored);
    await expect(getAutoValidDays()).resolves.toBe(expected);
  });
});

describe('getOfferPriceUsd', () => {
  it('reads the offer price key, and falls back to 20', async () => {
    valueOf('18.5');
    await expect(getOfferPriceUsd()).resolves.toBe(18.5);
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { key: 'private_monthly_offer_price' },
      select: { value: true },
    });
    valueOf('nonsense');
    await expect(getOfferPriceUsd()).resolves.toBe(20);
  });
});

describe('saveOfferSetting', () => {
  const admin = { id: 'a1', email: 'admin@example.com' };
  const meta = { valueType: 'string' as const, description: 'd' };

  it('writes the value and a history row, and says it changed', async () => {
    await expect(
      saveOfferSetting('k', 'MANUAL', 'AUTO', meta, admin, 'why')
    ).resolves.toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith({
      where: { key: 'k' },
      create: expect.objectContaining({
        key: 'k',
        value: 'AUTO',
        category: 'offers',
        updatedBy: 'a1',
      }),
      update: { value: 'AUTO', updatedBy: 'a1' },
    });
    expect(mockHistoryCreate).toHaveBeenCalledWith({
      data: {
        configKey: 'k',
        oldValue: 'MANUAL',
        newValue: 'AUTO',
        changedBy: 'admin@example.com',
        reason: 'why',
      },
    });
  });

  it('writes nothing when the value is unchanged', async () => {
    await expect(
      saveOfferSetting('k', 'AUTO', 'AUTO', meta, admin)
    ).resolves.toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(mockHistoryCreate).not.toHaveBeenCalled();
  });
});
