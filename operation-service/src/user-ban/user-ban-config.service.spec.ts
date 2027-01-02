/**
 * UB-2b: the `user_ban.*` reader over the UB-1b registry. No row is seeded, so a missing row is the
 * registry default, a bad row falls back to it with one log line, and reading creates nothing.
 */

import { Logger } from '@nestjs/common';

import { createUserBanDbFake, type Row } from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';

import { UserBanConfigService } from './user-ban-config.service';

function reader(rows: Row[] = []) {
  const db = createUserBanDbFake({ systemConfig: rows });
  return {
    db,
    config: new UserBanConfigService(db.prisma as unknown as PrismaService),
  };
}

const row = (key: string, value: string): Row => ({ id: key, key, value });

describe('UserBanConfigService', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => warn.mockRestore());

  it('answers the registry default for a missing row, and creates none', async () => {
    const { config, db } = reader();

    await expect(config.mode()).resolves.toBe('off');
    await expect(config.terminateUndoHours()).resolves.toBe(24);
    await expect(config.signalsTerminatedMonths()).resolves.toBe(36);
    await expect(config.deviceMonths()).resolves.toBe(13);
    await expect(config.signupEventMonths()).resolves.toBe(12);
    await expect(config.allowlistedUserIds()).resolves.toEqual(new Set());

    expect(db.rows('systemConfig')).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers a stored string, number and JSON value', async () => {
    const soon = new Date(Date.now() + 86_400_000).toISOString();
    const { config } = reader([
      row('user_ban.mode', 'shadow'),
      row('user_ban.terminate.undo_hours', '48'),
      row(
        'user_ban.allowlist',
        JSON.stringify([
          { kind: 'user', value: 'u1', reason: 'qa', expiresAt: soon },
          { kind: 'cidr', value: '10.0.0.0/8', reason: 'qa', expiresAt: soon },
        ])
      ),
    ]);

    await expect(config.mode()).resolves.toBe('shadow');
    await expect(config.terminateUndoHours()).resolves.toBe(48);
    // only `user` entries name an account
    await expect(config.allowlistedUserIds()).resolves.toEqual(new Set(['u1']));
  });

  it('falls back to the default for an invalid row and logs once, without the value', async () => {
    const { config } = reader([row('user_ban.mode', 'block-everyone')]);

    await expect(config.mode()).resolves.toBe('off');
    await expect(config.mode()).resolves.toBe('off');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('block-everyone');
    expect(JSON.stringify(warn.mock.calls)).toContain('user_ban.mode');
  });

  it('lets a database error through: a ban must not proceed past an unread allow-list', async () => {
    const { config, db } = reader();
    db.failNext('systemConfig.findUnique');

    await expect(config.allowlistedUserIds()).rejects.toThrow('forced failure');
  });
});
