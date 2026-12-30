/**
 * UB-2b: the narrow raw access to `ResellerProfile`. operation-service declares no model for that
 * table (a test of the reseller program keeps it out of this service's schema), so the ban cascade
 * reads and writes the three status columns by hand. `user-ban.pg.spec.ts` runs the statements.
 */

import { ResellerProfileStore } from './reseller-profile.store';

function transaction(rows: unknown[] = []) {
  const $queryRaw = jest.fn().mockResolvedValue(rows);
  const $executeRaw = jest.fn().mockResolvedValue(1);
  return {
    $queryRaw,
    $executeRaw,
    tx: { $queryRaw, $executeRaw } as unknown as Parameters<
      ResellerProfileStore['read']
    >[0],
  };
}

const sql = (call: unknown[]): string => (call[0] as string[]).join('?');

describe('ResellerProfileStore', () => {
  const store = new ResellerProfileStore();

  it('reads only the status columns, under a row lock', async () => {
    const t = transaction([
      { status: 'ACTIVE', suspendedAt: null, suspensionReason: null },
    ]);

    await expect(store.read(t.tx, 'u1')).resolves.toEqual({
      status: 'ACTIVE',
      suspendedAt: null,
      suspensionReason: null,
    });

    const call = t.$queryRaw.mock.calls[0] as unknown[];
    expect(sql(call)).toBe(
      'SELECT "status", "suspendedAt", "suspensionReason" FROM "ResellerProfile" WHERE "userId" = ? FOR UPDATE'
    );
    expect(call.slice(1)).toEqual(['u1']);
  });

  it('answers null for a user with no profile', async () => {
    await expect(store.read(transaction().tx, 'u1')).resolves.toBeNull();
  });

  it('names which of some users have a profile, reading only the id (order T2a)', async () => {
    const t = transaction([{ userId: 'u2' }]);

    await expect(store.userIdsAmong(t.tx, ['u1', 'u2'])).resolves.toEqual(
      new Set(['u2'])
    );

    const call = t.$queryRaw.mock.calls[0] as unknown[];
    expect(sql(call)).toBe(
      'SELECT "userId" FROM "ResellerProfile" WHERE "userId" IN (?)'
    );
    expect((call[1] as { values: unknown[] }).values).toEqual(['u1', 'u2']);
  });

  it('asks nothing for an empty list', async () => {
    const t = transaction();

    await expect(store.userIdsAmong(t.tx, [])).resolves.toEqual(new Set());

    expect(t.$queryRaw).not.toHaveBeenCalled();
  });

  it('writes only the status columns and updatedAt, with parameters', async () => {
    const t = transaction();
    const at = new Date('2026-12-25T10:00:00Z');

    await store.write(t.tx, 'u1', {
      status: 'SUSPENDED',
      suspendedAt: at,
      suspensionReason: 'USER_BAN:BC-ABC123',
    });

    const call = t.$executeRaw.mock.calls[0] as unknown[];
    expect(sql(call)).toBe(
      'UPDATE "ResellerProfile" SET "status" = ?, "suspendedAt" = ?, "suspensionReason" = ?, "updatedAt" = ? WHERE "userId" = ?'
    );
    expect(call.slice(1)).toEqual([
      'SUSPENDED',
      at,
      'USER_BAN:BC-ABC123',
      expect.any(Date),
      'u1',
    ]);
  });
});
