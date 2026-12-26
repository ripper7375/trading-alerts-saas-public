/**
 * @jest-environment node
 */

/**
 * The seller card shown with a warning (claim on redeem, Stage 1). A genuine code's seller comes
 * from the database, and its holder may still reach a suspended or former reseller about a refund.
 * A typed, unknown code only ever gets what the public directory shows.
 */

const mockFindFirst = jest.fn();
const mockFindUnique = jest.fn();

jest.mock('server-only', () => ({}));
const mockReviewsOn = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  isResellerReviewsEnabled: () => mockReviewsOn(),
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProfile: {
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
    },
  },
}));

import {
  type DirectoryProfileRow,
  buildSellerCard,
} from '@/lib/reseller/directory';
import {
  handleFromTypedCode,
  sellerCardForCode,
  sellerCardForTypedCode,
} from '@/lib/reseller/seller-card';

const NOW = new Date('2026-12-26T00:00:00.000Z');
const DAY = 86_400_000;

function row(over: Partial<DirectoryProfileRow> = {}): DirectoryProfileRow {
  return {
    partnerHandle: 'TONY',
    country: 'TH',
    status: 'ACTIVE',
    primaryPlatform: 'TIKTOK',
    primaryChannelUrl: 'https://tiktok.com/@tony',
    contracts: [
      {
        status: 'ACTIVE',
        startDate: new Date(NOW.getTime() - 100 * DAY),
        endDate: new Date(NOW.getTime() + 100 * DAY),
      },
    ],
    publicListing: {
      isPublished: true,
      displayName: 'Tony Gold Deals',
      publicContactChannel: 'LINE',
      publicContactHandle: '@tonygold',
    },
    ...over,
  };
}

const former = () => row({ status: 'TERMINATED' });
const holder = { holdsGenuineCode: true };

beforeEach(() => jest.resetAllMocks());

describe('buildSellerCard', () => {
  it('gives a verified published seller the public card, with no formerContact', () => {
    const card = buildSellerCard(row(), NOW, holder);
    expect(card).toMatchObject({
      status: 'VERIFIED_ACTIVE',
      publicContactHandle: '@tonygold',
    });
    expect(card).not.toHaveProperty('formerContact');
  });

  it.each(['SUSPENDED', 'TERMINATED'])(
    'gives a genuine-code holder the last business contact of a %s seller',
    (status) => {
      const card = buildSellerCard(row({ status }), NOW, holder);
      expect(card?.formerContact).toEqual({
        publicContactChannel: 'LINE',
        publicContactHandle: '@tonygold',
      });
      expect(card).not.toHaveProperty('publicContactHandle');
    }
  );

  it('gives no former contact from a listing that is not published', () => {
    const listing = { ...row().publicListing!, isPublished: false };
    const card = buildSellerCard(
      row({ status: 'TERMINATED', publicListing: listing }),
      NOW,
      holder
    );
    expect(card).not.toHaveProperty('formerContact');
  });

  it('never gives a former contact to someone without a genuine code', () => {
    const card = buildSellerCard(former(), NOW, { holdsGenuineCode: false });
    expect(card?.status).toBe('NO_LONGER_AUTHORIZED');
    expect(card).not.toHaveProperty('formerContact');
  });
});

describe('handleFromTypedCode', () => {
  it.each([
    ['DAVIN-TONY-ABCDEFGHJK', 'TONY'],
    [' davin - tony - zzz ', 'TONY'],
    ['\u200FDAVIN-TONY-NOTACODE', 'TONY'],
  ])('reads %j', (raw, handle) => {
    expect(handleFromTypedCode(raw)).toBe(handle);
  });

  it.each(['hello', 'FREE-TONY-ABC', 'DAVIN-T-ABC', ''])(
    'is null for %j',
    (raw) => expect(handleFromTypedCode(raw)).toBeNull()
  );
});

describe('the look-ups', () => {
  it('finds the seller of a typed code by handle, without a former contact', async () => {
    mockFindFirst.mockResolvedValue(former());
    const card = await sellerCardForTypedCode('DAVIN-TONY-XXXX', NOW);
    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { partnerHandle: 'TONY' } })
    );
    expect(card).not.toHaveProperty('formerContact');
  });

  it('is null for an unknown handle and for text that is not a code', async () => {
    mockFindFirst.mockResolvedValue(null);
    expect(await sellerCardForTypedCode('DAVIN-NOBODY-XX', NOW)).toBeNull();
    expect(await sellerCardForTypedCode('hello', NOW)).toBeNull();
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it('finds the seller of a genuine code by id', async () => {
    mockFindUnique.mockResolvedValue(former());
    const card = await sellerCardForCode('res-1', NOW);
    expect(mockFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'res-1' } })
    );
    expect(card?.formerContact?.publicContactHandle).toBe('@tonygold');
  });
});

describe('the link to the reviews page', () => {
  const unlisted = () => row({ publicListing: null });

  it('is offered for a verified, listed seller while reviews are on', async () => {
    mockReviewsOn.mockResolvedValue(true);
    mockFindUnique.mockResolvedValue(row());
    mockFindFirst.mockResolvedValue(row());
    await expect(sellerCardForCode('res-1', NOW)).resolves.toMatchObject({
      hasReviewsPage: true,
    });
    await expect(
      sellerCardForTypedCode('DAVIN-TONY-ABCDEFGHJK', NOW)
    ).resolves.toMatchObject({ hasReviewsPage: true });
  });

  it.each([
    ['reviews are off', false, row],
    ['the seller is unlisted', true, unlisted],
    ['the seller is no longer authorized', true, former],
  ])('is not offered when %s', async (_, on, make) => {
    mockReviewsOn.mockResolvedValue(on);
    mockFindUnique.mockResolvedValue(make());
    const card = await sellerCardForCode('res-1', NOW);
    expect(card).not.toHaveProperty('hasReviewsPage');
  });
});
