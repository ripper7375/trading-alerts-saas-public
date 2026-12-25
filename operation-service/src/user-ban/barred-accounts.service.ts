/**
 * Which accounts the background senders skip (design v1.2 §9.3): alerts and reminders have no
 * session, so the session verdict never sees them. No row is changed by a ban: an unban resumes
 * everything as it was.
 *
 * The list is cached for two seconds, like the gate. When the database cannot be read the last list
 * is kept, and an engine that never read one mutes nobody (the existing fail-open stance).
 */

import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

export const BARRED_CACHE_TTL_MS = 2_000;

@Injectable()
export class BarredAccountsService {
  private readonly logger = new Logger(BarredAccountsService.name);
  private known: ReadonlySet<string> = new Set();
  private until = 0;
  private loading?: Promise<ReadonlySet<string>>;

  constructor(private readonly prisma: PrismaService) {}

  /** The banned and terminated accounts, an ADMIN never. */
  barredIds(): Promise<ReadonlySet<string>> {
    if (Date.now() < this.until) return Promise.resolve(this.known);
    this.loading ??= this.load().finally(() => {
      this.loading = undefined;
    });
    return this.loading;
  }

  async isBarred(userId: string): Promise<boolean> {
    return (await this.barredIds()).has(userId);
  }

  /** The next question reads the database again. */
  forget(): void {
    this.until = 0;
  }

  private async load(): Promise<ReadonlySet<string>> {
    try {
      const rows = await this.prisma.user.findMany({
        where: {
          accountStatus: { in: ['BANNED', 'TERMINATED'] },
          role: { not: 'ADMIN' },
        },
        select: { id: true },
      });
      this.known = new Set(rows.map((row) => row.id));
    } catch (error) {
      this.logger.error('could not read the barred accounts', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
    this.until = Date.now() + BARRED_CACHE_TTL_MS;
    return this.known;
  }
}
