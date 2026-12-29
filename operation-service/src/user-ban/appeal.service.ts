/**
 * What a suspended person may read and send about their own case (design v1.2 §10, order UB-4):
 * the state of the case, one appeal, and one addendum within a day. Every caller arrives through
 * `AppealTicketGuard`, and every call checks again that the case is that account's.
 *
 * A write locks the user row first, as the admin actions of `UserBanService` do, so an appeal and
 * an unban at the same moment happen one after the other. The appeal's words are kept in the appeal
 * row only: never in the audit trail, the outbox or a log.
 */

import {
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  UB_ERROR_HTTP_STATUS,
  type UbErrorCode,
} from '@trading-alerts/types/user-ban';

import {
  clearAppealCodeAttempts,
  consumeOnce,
  reserveAppealCodeAttempt,
  TOTP_REPLAY_TTL_SECONDS,
  twoFactorKeys,
  TwoFactorUnavailableError,
} from '../auth/two-factor-token.util';
import { RetryAfterException } from '../common/filters/retry-after.exception';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { decryptSecret, verifyTOTP } from '../two-factor/two-factor.util';

/** The account and the case a ticket names. */
export interface AppealSubject {
  userId: string;
  caseId: string;
}

/** `kept`: the appeal was read and the suspension stays. `closed`: the account is terminated. */
export type AppealState =
  | 'none'
  | 'under_review'
  | 'kept'
  | 'restored'
  | 'closed';

export interface AppealStatus {
  ref: string;
  bannedAt: string;
  state: AppealState;
  appealAllowed: boolean;
  addendumAllowed: boolean;
  /** The account has two-factor: sending needs a current authenticator code. */
  codeRequired: boolean;
}

export const ADDENDUM_WINDOW_MS = 24 * 3_600_000;

type Tx = Prisma.TransactionClient;
type Reader = Pick<Tx, 'user' | 'userBanCase' | 'userBanAppeal'>;

interface Found {
  user: {
    accountStatus: string;
    twoFactorEnabled: boolean;
    twoFactorSecret: string | null;
  };
  banCase: { ref: string; status: string; bannedAt: Date };
  appeal: {
    status: string;
    addendum: string | null;
    submittedAt: Date;
  } | null;
}

function refusal(
  status: number,
  error: string,
  message: string
): HttpException {
  return new HttpException({ error, message }, status);
}

function ubRefusal(code: UbErrorCode, message: string): HttpException {
  return refusal(UB_ERROR_HTTP_STATUS[code], code, message);
}

const invalid = (): HttpException =>
  ubRefusal('APPEAL_INVALID', 'This case cannot take that now');

const alreadyFiled = (): HttpException =>
  ubRefusal('APPEAL_ALREADY_FILED', 'This has already been sent');

function stateOf({ user, banCase, appeal }: Found): AppealState {
  if (banCase.status === 'TERMINATED' || user.accountStatus === 'TERMINATED') {
    return 'closed';
  }
  if (banCase.status === 'UNBANNED' || user.accountStatus === 'ACTIVE') {
    return 'restored';
  }
  if (!appeal) return 'none';
  return appeal.status === 'PENDING' ? 'under_review' : 'kept';
}

function statusOf(found: Found): AppealStatus {
  const state = stateOf(found);
  const { appeal } = found;
  return {
    ref: found.banCase.ref,
    bannedAt: found.banCase.bannedAt.toISOString(),
    state,
    appealAllowed: state === 'none',
    addendumAllowed:
      state === 'under_review' &&
      !!appeal &&
      appeal.addendum === null &&
      Date.now() - appeal.submittedAt.getTime() < ADDENDUM_WINDOW_MS,
    codeRequired: found.user.twoFactorEnabled,
  };
}

/** Refuses a first appeal the case cannot take. */
function requireAppealAllowed(found: Found): void {
  if (found.appeal) throw alreadyFiled();
  if (stateOf(found) !== 'none') throw invalid();
}

/** Refuses an addendum the case cannot take. */
function requireAddendumAllowed(found: Found): void {
  if (found.appeal && found.appeal.addendum !== null) throw alreadyFiled();
  if (!statusOf(found).addendumAllowed) throw invalid();
}

@Injectable()
export class AppealService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  async status(subject: AppealSubject): Promise<AppealStatus> {
    return statusOf(await this.read(this.prisma, subject));
  }

  async submit(
    subject: AppealSubject,
    input: { message: string; code?: string; locale?: string }
  ): Promise<AppealStatus> {
    const { userId, caseId } = subject;
    const before = await this.read(this.prisma, subject);
    // Before the code: a request that could never be taken spends no attempt.
    requireAppealAllowed(before);
    await this.requireCode(userId, before.user, input.code);

    return this.prisma.$transaction(async (tx) => {
      const found = await this.lockAndRead(tx, subject);
      requireAppealAllowed(found);
      await tx.userBanAppeal.create({
        data: {
          caseId,
          userId,
          message: input.message,
          locale: input.locale ?? null,
        },
      });
      // A new appeal is new evidence: the version moves, so an admin reloads before deciding.
      await tx.userBanCase.update({
        where: { id: caseId },
        data: { status: 'APPEALED', version: { increment: 1 } },
      });
      await this.audit(tx, subject, 'APPEAL_SUBMITTED');
      await tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: userId,
          eventType: 'USER_APPEAL_SUBMITTED',
          payload: { caseId, caseRef: found.banCase.ref },
        },
      });
      return statusOf(await this.read(tx, subject));
    });
  }

  async addendum(
    subject: AppealSubject,
    input: { message: string; code?: string }
  ): Promise<AppealStatus> {
    const { userId, caseId } = subject;
    const before = await this.read(this.prisma, subject);
    requireAddendumAllowed(before);
    await this.requireCode(userId, before.user, input.code);

    return this.prisma.$transaction(async (tx) => {
      requireAddendumAllowed(await this.lockAndRead(tx, subject));
      await tx.userBanAppeal.update({
        where: { caseId },
        data: { addendum: input.message },
      });
      await tx.userBanCase.update({
        where: { id: caseId },
        data: { version: { increment: 1 } },
      });
      await this.audit(tx, subject, 'APPEAL_ADDENDUM');
      return statusOf(await this.read(tx, subject));
    });
  }

  private async read(
    client: Reader,
    { userId, caseId }: AppealSubject
  ): Promise<Found> {
    const banCase = await client.userBanCase.findUnique({
      where: { id: caseId },
      select: { userId: true, ref: true, status: true, bannedAt: true },
    });
    if (!banCase || banCase.userId !== userId) throw invalid();
    const user = await client.user.findUnique({
      where: { id: userId },
      select: {
        accountStatus: true,
        twoFactorEnabled: true,
        twoFactorSecret: true,
      },
    });
    if (!user) throw invalid();
    const appeal = await client.userBanAppeal.findUnique({
      where: { caseId },
      select: { status: true, addendum: true, submittedAt: true },
    });
    return { user, banCase, appeal };
  }

  private async lockAndRead(tx: Tx, subject: AppealSubject): Promise<Found> {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${subject.userId} FOR UPDATE`;
    return this.read(tx, subject);
  }

  private async audit(
    tx: Tx,
    { userId, caseId }: AppealSubject,
    action: 'APPEAL_SUBMITTED' | 'APPEAL_ADDENDUM'
  ): Promise<void> {
    await tx.userBanAuditLog.create({
      data: { caseId, actorType: 'USER', actorId: userId, action },
    });
  }

  /**
   * An account with two-factor proves the second factor to send anything (order UB-4, K2), so a
   * stolen password cannot use up the one appeal. Five wrong codes in 15 minutes close it, a code
   * works once, and Redis down is a refusal.
   */
  private async requireCode(
    userId: string,
    user: Found['user'],
    code: string | undefined
  ): Promise<void> {
    if (!user.twoFactorEnabled) return;
    if (!code) {
      throw refusal(400, 'CODE_REQUIRED', 'Enter your authenticator code');
    }
    if (!user.twoFactorSecret) {
      throw new InternalServerErrorException('Invalid 2FA configuration');
    }
    let secret: string;
    try {
      secret = decryptSecret(user.twoFactorSecret);
    } catch {
      throw new InternalServerErrorException('Invalid 2FA configuration');
    }

    const wrong = (): HttpException =>
      refusal(400, 'CODE_INVALID', 'Invalid verification code');
    try {
      const redis = this.redis.getClient();
      const attempt = await reserveAppealCodeAttempt(redis, userId);
      if (attempt.blocked) {
        const message = 'Too many failed attempts. Please try again later.';
        throw new RetryAfterException(
          { error: 'APPEAL_RATE_LIMITED', message },
          HttpStatus.TOO_MANY_REQUESTS,
          attempt.retryAfterSeconds
        );
      }
      if (
        !verifyTOTP(code, secret) ||
        !(await consumeOnce(
          redis,
          twoFactorKeys.totp(userId, code),
          TOTP_REPLAY_TTL_SECONDS
        ))
      ) {
        throw wrong();
      }
      await clearAppealCodeAttempts(redis, userId);
    } catch (error) {
      if (error instanceof TwoFactorUnavailableError) {
        throw new ServiceUnavailableException({
          error: 'APPEAL_UNAVAILABLE',
          message: 'Verification is temporarily unavailable. Please try again.',
        });
      }
      throw error;
    }
  }
}
