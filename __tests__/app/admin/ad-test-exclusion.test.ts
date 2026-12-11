/**
 * @jest-environment node
 */

/**
 * WP-B6 (decision D17): an admin marks a staff, tester or duplicate account so
 * the ad test does not count its trial and payments.
 */

import { setAdTestExclusion } from '@/app/admin/users/[id]/actions';
import { requireAdmin } from '@/lib/auth/session';

const mockUpdateMany = jest.fn();
const mockRevalidate = jest.fn();

jest.mock('@/lib/auth/session', () => ({ requireAdmin: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    trialGrant: {
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
    },
  },
}));
jest.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidate(path),
}));

const mockRequireAdmin = requireAdmin as jest.Mock;

const form = (value?: string): FormData => {
  const data = new FormData();
  if (value !== undefined) data.set('excluded', value);
  return data;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockUpdateMany.mockResolvedValue({ count: 1 });
});

it.each(['staff', 'tester', 'duplicate'])(
  'marks the grant %s',
  async (value) => {
    await setAdTestExclusion('user-1', form(value));
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: { excluded: value },
    });
    expect(mockRevalidate).toHaveBeenCalledWith('/admin/users/user-1');
  }
);

it('counts the account again when the mark is removed', async () => {
  await setAdTestExclusion('user-1', form(''));
  expect(mockUpdateMany).toHaveBeenCalledWith({
    where: { userId: 'user-1' },
    data: { excluded: null },
  });
});

it('changes nothing for a value that is not one of the three', async () => {
  await setAdTestExclusion('user-1', form('vip'));
  await setAdTestExclusion('user-1', form());
  // a missing field reads as "remove the mark"; an unknown word is ignored
  expect(mockUpdateMany).toHaveBeenCalledTimes(1);
});

it('is for admins only', async () => {
  mockRequireAdmin.mockRejectedValue(new Error('Forbidden'));
  await expect(setAdTestExclusion('user-1', form('staff'))).rejects.toThrow(
    'Forbidden'
  );
  expect(mockUpdateMany).not.toHaveBeenCalled();
});
