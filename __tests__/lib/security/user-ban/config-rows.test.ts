/**
 * @jest-environment node
 */
/**
 * The settings read of the signal emitters: plain `pg`, so that `proxy.ts` does not carry the
 * Prisma client.
 */

const mockQuery = jest.fn();
const mockOn = jest.fn();
const mockCreatePool = jest.fn(() => ({ query: mockQuery, on: mockOn }));

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/pool', () => ({
  createDatabasePool: () => mockCreatePool(),
}));
jest.mock('@/lib/db/prisma', () => {
  throw new Error('the Prisma client must not be loaded');
});

import {
  readAccountRole,
  readConfigRows,
} from '@/lib/security/user-ban/config-rows';

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({
    rows: [{ key: 'user_ban.mode', value: 'shadow' }],
  });
});

it('asks for the named keys, as parameters', async () => {
  await expect(
    readConfigRows(['user_ban.mode', "x'; drop table y; --"])
  ).resolves.toEqual([{ key: 'user_ban.mode', value: 'shadow' }]);

  const [sql, values] = mockQuery.mock.calls[0]!;
  expect(sql).toBe(
    'SELECT "key", "value" FROM "SystemConfig" WHERE "key" = ANY($1::text[])'
  );
  expect(values).toEqual([['user_ban.mode', "x'; drop table y; --"]]);
});

it('keeps one pool, and a dropped idle connection does not crash the process', async () => {
  await readConfigRows(['a']);
  await readConfigRows(['b']);

  expect(mockCreatePool).toHaveBeenCalledTimes(1);
  expect(mockOn).toHaveBeenCalledWith('error', expect.any(Function));
});

it('passes a failure to the caller', async () => {
  mockQuery.mockRejectedValue(new Error('database away'));
  await expect(readConfigRows(['a'])).rejects.toThrow('database away');
});

it('asks for the role of one account, as a parameter', async () => {
  mockQuery.mockResolvedValue({ rows: [{ role: 'ADMIN' }] });
  await expect(readAccountRole("x'; drop table y; --")).resolves.toBe('ADMIN');

  const [sql, values] = mockQuery.mock.calls[0]!;
  expect(sql).toBe('SELECT "role" FROM "User" WHERE "id" = $1');
  expect(values).toEqual(["x'; drop table y; --"]);
});

it('has no role for an account that is not there', async () => {
  mockQuery.mockResolvedValue({ rows: [] });
  await expect(readAccountRole('gone')).resolves.toBeUndefined();
});
