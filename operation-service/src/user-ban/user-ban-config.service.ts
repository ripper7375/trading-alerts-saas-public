/**
 * Reads `user_ban.*` from `SystemConfig` through the UB-1b registry. No row is seeded: a missing
 * row is the registry default (`mode` is `off`), and a row that fails validation also falls back to
 * it, with one log line. Reading writes nothing. A database error is the caller's: a ban must not
 * go ahead past an allow-list nobody could read.
 */

import { Injectable, Logger } from '@nestjs/common';
import { resolveUbConfig, type UbMode } from '@trading-alerts/types/user-ban';

import { PrismaService } from '../prisma/prisma.service';

interface AllowlistEntry {
  kind: 'user' | 'device' | 'cidr';
  value: string;
  expiresAt: string;
}

@Injectable()
export class UserBanConfigService {
  private readonly logger = new Logger(UserBanConfigService.name);
  private readonly reported = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  async mode(): Promise<UbMode> {
    return (await this.get('user_ban.mode')) as UbMode;
  }

  async terminateUndoHours(): Promise<number> {
    return (await this.get('user_ban.terminate.undo_hours')) as number;
  }

  async signalsTerminatedMonths(): Promise<number> {
    return (await this.get(
      'user_ban.retention.signals_terminated_months'
    )) as number;
  }

  /** The users the allow-list exempts now (design §8.6). Device and range entries name no account. */
  async allowlistedUserIds(now = new Date()): Promise<ReadonlySet<string>> {
    const entries = (await this.get('user_ban.allowlist')) as AllowlistEntry[];
    return new Set(
      entries
        .filter(
          (entry) =>
            entry.kind === 'user' && Date.parse(entry.expiresAt) > now.getTime()
        )
        .map((entry) => entry.value)
    );
  }

  private async get(key: string): Promise<unknown> {
    const row = await this.prisma.systemConfig.findUnique({
      where: { key },
      select: { value: true },
    });
    const { value, source } = resolveUbConfig(key, row?.value);
    if (source === 'invalid' && !this.reported.has(key)) {
      this.reported.add(key);
      this.logger.warn(`${key} holds an invalid value; the default is used`);
    }
    return value;
  }
}
