/**
 * Regional user counts describe the accounts that exist: a deleted account
 * keeps its `User` row (soft delete) but is no longer a user of any country.
 * Its past sales are still sales, so the threshold figures keep them.
 */

jest.mock('next/cache', () => ({
  unstable_cache: <T>(fn: T): T => fn,
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: { $queryRawUnsafe: jest.fn() },
}));
jest.mock('@/lib/fx/usd-rates', () => ({ getUsdRateTable: jest.fn() }));

import { getRegionalAnalytics } from '@/lib/admin/analytics/regional';
import { prisma } from '@/lib/db/prisma';
import { getUsdRateTable } from '@/lib/fx/usd-rates';

const query = prisma.$queryRawUnsafe as unknown as jest.Mock;
const rateTable = getUsdRateTable as unknown as jest.Mock;

async function queriesRun(): Promise<{ users: string; others: string[] }> {
  await getRegionalAnalytics();
  const all = query.mock.calls.map(([sql]) => sql as string);
  const users = all.find((sql) => sql.includes('user_country'))!;
  return { users, others: all.filter((sql) => sql !== users) };
}

describe('getRegionalAnalytics and deleted accounts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    query.mockResolvedValue([]);
    rateTable.mockResolvedValue({ provider: 'fallback', rates: { USD: 1 } });
  });

  it('counts only accounts that have not been deleted', async () => {
    const { users } = await queriesRun();

    expect(users).toMatch(
      /FROM "User" u\s[\s\S]*?WHERE u\."deletedAt" IS NULL\s*\)/
    );
  });

  it('keeps the sales of deleted accounts in the threshold figures', async () => {
    const { others } = await queriesRun();

    expect(others.length).toBeGreaterThan(0);
    expect(others.join('\n')).not.toContain('deletedAt');
  });
});
