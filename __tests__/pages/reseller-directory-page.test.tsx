/**
 * @jest-environment node
 */

/**
 * `/reseller/directory` tells the view whether a code that does not work can be appealed: only
 * while claim on redeem is on, with the length of the code DavinTrade may issue.
 */
jest.mock('server-only', () => ({}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: jest.fn(async () => true),
  isResellerReviewsEnabled: jest.fn(async () => false),
  isResellerClaimEnabled: jest.fn(),
  getResellerSettings: jest.fn(async () => ({
    settings: { codeDurationDays: { value: 30 } },
  })),
}));
jest.mock('@/lib/reseller/directory', () => ({
  directoryQuerySchema: {
    safeParse: jest.fn(({ q }: { q?: string }) =>
      q === '!'
        ? { success: false }
        : { success: true, data: { sort: 'handle' } }
    ),
  },
  listDirectoryCountries: jest.fn(async () => []),
  searchDirectory: jest.fn(async () => ({ items: [] })),
}));
jest.mock('@/components/reseller/directory/directory-view', () => ({
  DirectoryView: () => null,
}));

import ResellerDirectoryPage from '@/app/reseller/directory/page';
import { isResellerClaimEnabled } from '@/lib/reseller/config';

const claimEnabled = isResellerClaimEnabled as jest.Mock;

async function props(
  claim: boolean,
  q?: string
): Promise<Record<string, unknown>> {
  claimEnabled.mockResolvedValue(claim);
  const element = await ResellerDirectoryPage({
    searchParams: Promise.resolve(q ? { q } : {}),
  });
  return element.props as Record<string, unknown>;
}

describe('/reseller/directory: appeals', () => {
  it.each([undefined, '!'])(
    'passes the code length while claim on redeem is on (query %s)',
    async (q) => {
      expect((await props(true, q))['appealDays']).toBe(30);
    }
  );

  it('passes nothing while it is off', async () => {
    expect((await props(false))['appealDays']).toBeNull();
  });
});
