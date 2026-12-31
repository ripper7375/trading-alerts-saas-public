/**
 * The sign-up guard over this service's database and Redis (order UB-5b). The rules are in
 * `checkSignup` (`@trading-alerts/types/user-ban-server`), which the web app runs too. Nothing
 * here throws: a sign-up is never stopped by a failure of the guard.
 */

import { Injectable, Logger } from '@nestjs/common';
import { UB_KILL_KEY } from '@trading-alerts/types/user-ban';
import {
  checkSignup,
  parseKeyring,
  type SignupAttempt,
  type SignupGuardStore,
  type SignupVerdict,
} from '@trading-alerts/types/user-ban-server';

import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

/** The longest a sign-up waits to be told the kill switch is not set. */
const KILL_READ_TIMEOUT_MS = 2_000;

@Injectable()
export class SignupGuardService {
  private readonly logger = new Logger(SignupGuardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  check(attempt: SignupAttempt): Promise<SignupVerdict> {
    return checkSignup(
      this.store(),
      () => parseKeyring(process.env),
      attempt,
      (error) => this.report('check', error)
    );
  }

  /** Best effort: the record of a sign-up that went on names the account it made. */
  async linkUser(ref: string, userId: string): Promise<void> {
    try {
      await this.prisma.signupBlockEvent.updateMany({
        where: { ref },
        data: { userId },
      });
    } catch (error) {
      this.report('link', error);
    }
  }

  private store(): SignupGuardStore {
    return {
      configValues: async (keys) => {
        const rows = await this.prisma.systemConfig.findMany({
          where: { key: { in: [...keys] } },
          select: { key: true, value: true },
        });
        return new Map(rows.map((row) => [row.key, row.value]));
      },
      liveRows: async (hashes) => {
        const rows = await this.prisma.blockedIdentity.findMany({
          where: {
            valueHash: { in: [...hashes] },
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          select: {
            caseId: true,
            kind: true,
            valueHash: true,
            osFamily: true,
            browser: true,
            shared: true,
            createdAt: true,
            expiresAt: true,
            revokedAt: true,
          },
        });
        return rows as Awaited<ReturnType<SignupGuardStore['liveRows']>>;
      },
      hasAllowance: async (emailHashes, now) =>
        (await this.prisma.signupAllowance.findFirst({
          where: {
            emailHash: { in: [...emailHashes] },
            expiresAt: { gt: now },
          },
          select: { id: true },
        })) !== null,
      recordEvent: async (record) => {
        await this.prisma.signupBlockEvent.create({ data: record });
      },
      refusalsStopped: () => this.killSwitchMayBeSet(),
    };
  }

  /** False only when Redis answered that the key is not there. */
  private async killSwitchMayBeSet(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const found = await Promise.race([
        this.redis.getClient().exists(UB_KILL_KEY),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('no answer')),
            KILL_READ_TIMEOUT_MS
          );
        }),
      ]);
      return found !== 0;
    } catch (error) {
      this.report('kill switch', error);
      return true;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The name and code only: a database message can quote the values it was given. */
  private report(step: string, error: unknown): void {
    const name = error instanceof Error ? error.name : 'unknown';
    const code = (error as { code?: string } | null)?.code ?? '';
    this.logger.error(
      `SIGNUP_GUARD_FAILED (${step}): the sign-up goes on: ${name} ${code}`.trim()
    );
  }
}
