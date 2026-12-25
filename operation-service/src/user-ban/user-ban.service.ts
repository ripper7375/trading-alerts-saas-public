/**
 * The only implementation of ban, unban, terminate and its 24-hour undo (design v1.2 §9.2, §9.4,
 * §9.5, §9.6; order UB-2b).
 *
 * Each action is one database transaction that locks the user row first: the state of the account,
 * the revoked sessions, the case, the cascade, the outbox event and the audit row commit together
 * or not at all. Redis is written only after the commit, by `BanGateService`; a failure there is
 * reported as `gate: 'failed'` and the database stands. The outbox delivery retries the write a
 * few times. If those fail too, only repeating the call rewrites the keys, so a caller must treat
 * `gate: 'failed'` as unfinished.
 *
 * No Stripe call is made here (order UB2-7): billing is flagged by the case's snapshot and left
 * alone. The affiliate and reseller cascade is record-first (UB2-8): it sets the profile status and
 * remembers what it was, so an unban restores only what this case set.
 */

import { randomInt } from 'crypto';

import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { BanTrigger, Prisma } from '@prisma/client';
import {
  UB_ERROR_HTTP_STATUS,
  type UbErrorCode,
} from '@trading-alerts/types/user-ban';

import { DELETION_STATUS } from '../account-deletion/account-deletion.constants';
import { revokeAllUserAccess } from '../account-deletion/revoke-user-access';
import { PrismaService } from '../prisma/prisma.service';

import { BanGateService } from './ban-gate.service';
import { ResellerProfileStore } from './reseller-profile.store';
import { UserBanConfigService } from './user-ban-config.service';

export interface BanCommand {
  userId: string;
  /** `SYSTEM` is the detection engine (UB-6); it has no id. */
  actor: { type: 'ADMIN' | 'SYSTEM'; id?: string };
  trigger: BanTrigger;
  mode: 'manual' | 'enforce' | 'enforce_critical';
  ruleIds?: string[];
  riskScore?: number;
  summary: string;
  reason?: string;
  /** `SecuritySignal` ids to attach to the case. */
  evidenceIds?: string[];
  netSnapshot?: Prisma.InputJsonObject;
  atoHint?: boolean;
}

/** `failed`: the database is committed but Redis was not written. */
export type GateResult = 'synced' | 'failed';

export interface BanResult {
  outcome: 'banned' | 'already_banned';
  caseRef: string | null;
  gate: GateResult;
}

export interface CaseResult<Outcome extends string> {
  outcome: Outcome;
  caseRef: string;
  gate: GateResult;
}

interface ProfileBefore {
  status: string;
  suspendedAt: string | null;
  suspensionReason: string | null;
  /** False when the cascade left the profile as it found it. */
  changed: boolean;
}

interface PriorStatuses {
  affiliate: ProfileBefore | null;
  reseller: ProfileBefore | null;
  /** Written by terminate, read by its undo. */
  terminate?: {
    isActive: boolean;
    affiliate: string | null;
    /** The account-deletion requests terminate cancelled, as they were. */
    deletionRequests?: { id: string; status: string }[];
  };
}

type Tx = Prisma.TransactionClient;

const OPEN_CASE: readonly string[] = ['OPEN', 'APPEALED'];
const PROBATION_DAYS = 30;
const DAY_MS = 86_400_000;
/** Crockford base32: no I, L, O or U, so a reference read aloud stays unambiguous. */
const REF_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function newCaseRef(): string {
  let ref = 'BC-';
  for (let i = 0; i < 6; i += 1) {
    ref += REF_ALPHABET[randomInt(REF_ALPHABET.length)];
  }
  return ref;
}

/** `AllExceptionsFilter` passes `error` and `message` through. */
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

const before = (
  profile: {
    status: string;
    suspendedAt: Date | null;
    suspensionReason: string | null;
  },
  changed: boolean
): ProfileBefore => ({
  status: profile.status,
  suspendedAt: profile.suspendedAt?.toISOString() ?? null,
  suspensionReason: profile.suspensionReason,
  changed,
});

const asDate = (value: string | null): Date | null =>
  value === null ? null : new Date(value);

@Injectable()
export class UserBanService {
  private readonly logger = new Logger(UserBanService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: UserBanConfigService,
    private readonly gate: BanGateService,
    private readonly resellers: ResellerProfileStore
  ) {}

  /** A ban by an administrator: not gated by `user_ban.mode`, which governs detection only. */
  manualBan(input: {
    userId: string;
    adminId: string;
    reason: string;
  }): Promise<BanResult> {
    return this.ban({
      userId: input.userId,
      actor: { type: 'ADMIN', id: input.adminId },
      trigger: 'MANUAL_ADMIN',
      mode: 'manual',
      summary: `Manual ban: ${input.reason}`,
      reason: input.reason,
    });
  }

  async ban(command: BanCommand): Promise<BanResult> {
    const { userId } = command;
    const allowlisted = await this.config.allowlistedUserIds();

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await this.lockUser(tx, userId);
      if (!user) throw refusal(404, 'USER_NOT_FOUND', 'No such user');
      if (user.role === 'ADMIN') {
        throw refusal(
          409,
          'TARGET_IS_ADMIN',
          'An administrator cannot be banned'
        );
      }
      if (allowlisted.has(userId)) {
        throw refusal(
          409,
          'TARGET_ALLOWLISTED',
          'This user is on the allow-list'
        );
      }
      if (user.accountStatus !== 'ACTIVE') {
        const existing = await tx.userBanCase.findFirst({
          where: {
            userId,
            status: { in: ['OPEN', 'APPEALED', 'TERMINATED'] },
          },
          orderBy: { bannedAt: 'desc' },
          select: { ref: true },
        });
        return {
          outcome: 'already_banned' as const,
          caseRef: existing?.ref ?? null,
        };
      }

      const now = new Date();
      const ref = newCaseRef();
      const marker = `USER_BAN:${ref}`;

      await tx.user.update({
        where: { id: userId },
        data: { accountStatus: 'BANNED' },
      });
      const revoked = await revokeAllUserAccess(tx, userId);

      const subscription = await tx.subscription.findUnique({
        where: { userId },
        select: { status: true, stripeSubscriptionId: true },
      });
      const affiliate = await this.suspendAffiliate(tx, userId, marker, now);
      const reseller = await this.suspendReseller(tx, userId, marker, now);
      const priorStatuses: PriorStatuses = {
        affiliate: affiliate && before(affiliate, affiliate.changed),
        reseller: reseller && before(reseller, reseller.changed),
      };

      const banCase = await tx.userBanCase.create({
        data: {
          ref,
          userId,
          status: 'OPEN',
          trigger: command.trigger,
          mode: command.mode,
          ruleIds: command.ruleIds ?? [],
          riskScore: command.riskScore ?? 0,
          summary: command.summary.slice(0, 500),
          atoHint: command.atoHint ?? false,
          userSnapshot: {
            tier: user.tier,
            role: user.role,
            isActive: user.isActive,
            subscription: subscription && {
              status: subscription.status,
              stripeSubscriptionId: subscription.stripeSubscriptionId,
            },
            affiliate: affiliate && {
              status: affiliate.status,
              pendingCommissions: String(affiliate.pendingCommissions),
            },
            reseller: reseller && { status: reseller.status },
          },
          netSnapshot: command.netSnapshot ?? {},
          priorStatuses: priorStatuses as unknown as Prisma.InputJsonObject,
          bannedAt: now,
          bannedBy: command.actor.id ?? null,
        },
        select: { id: true },
      });
      if (command.evidenceIds?.length) {
        await tx.securitySignal.updateMany({
          where: { id: { in: command.evidenceIds }, userId, caseId: null },
          data: { caseId: banCase.id },
        });
      }

      await this.record(tx, {
        userId,
        caseId: banCase.id,
        caseRef: ref,
        event: 'USER_BANNED',
        actorType: command.actor.type,
        actorId: command.actor.id ?? null,
        action: 'BAN_APPLIED',
        detail: {
          trigger: command.trigger,
          reason: command.reason ?? null,
          revoked,
          suspended: {
            affiliate: affiliate?.changed ?? false,
            reseller: reseller?.changed ?? false,
          },
        },
      });
      return { outcome: 'banned' as const, caseRef: ref };
    });

    // Also on `already_banned`: a second call repairs a tombstone Redis lost.
    return { ...result, gate: await this.syncGate(userId) };
  }

  async unban(input: {
    caseRef: string;
    adminId: string;
    note?: string;
  }): Promise<CaseResult<'unbanned' | 'already_active'>> {
    const { caseRef, adminId } = input;
    const userId = await this.userOfCase(caseRef);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const { user, banCase } = await this.lockCase(tx, userId, caseRef);
      if (user.accountStatus === 'TERMINATED') {
        throw ubRefusal(
          'ACCOUNT_TERMINATED',
          'A terminated account is restored by undoing the termination'
        );
      }
      if (banCase.status === 'UNBANNED' && user.accountStatus === 'ACTIVE') {
        return 'already_active' as const;
      }
      if (!OPEN_CASE.includes(banCase.status)) {
        throw refusal(409, 'CASE_NOT_OPEN', 'This case is already closed');
      }

      const now = new Date();
      await tx.user.update({
        where: { id: userId },
        data: { accountStatus: 'ACTIVE' },
      });
      await this.restoreProfiles(
        tx,
        userId,
        caseRef,
        banCase.priorStatuses as unknown as PriorStatuses
      );
      await tx.userBanCase.update({
        where: { ref: caseRef },
        data: {
          status: 'UNBANNED',
          resolution: 'UNBANNED',
          resolvedAt: now,
          resolvedBy: adminId,
          resolutionNote: input.note ?? null,
          probationUntil: new Date(now.getTime() + PROBATION_DAYS * DAY_MS),
          version: { increment: 1 },
        },
      });
      await this.record(tx, {
        userId,
        caseId: banCase.id,
        caseRef,
        event: 'USER_UNBANNED',
        actorType: 'ADMIN',
        actorId: adminId,
        action: 'UNBAN',
        detail: { note: input.note ?? null },
      });
      return 'unbanned' as const;
    });

    return { outcome, caseRef, gate: await this.syncGate(userId) };
  }

  /**
   * Permanent closure of a banned account, undoable for `terminate.undo_hours`. The admin route
   * (UB-3) verifies the step-up; here only its presence and the typed reference are checked.
   */
  async terminate(input: {
    caseRef: string;
    adminId: string;
    reason: string;
    confirmation: string;
    stepUpToken?: string;
  }): Promise<CaseResult<'terminated' | 'already_terminated'>> {
    const { caseRef, adminId, reason } = input;
    this.requireStepUp(input.stepUpToken);
    if (input.confirmation.trim() !== `TERMINATE ${caseRef}`) {
      throw refusal(
        400,
        'CONFIRMATION_MISMATCH',
        'Type TERMINATE and the case reference to confirm'
      );
    }
    const undoHours = await this.config.terminateUndoHours();
    const signalMonths = await this.config.signalsTerminatedMonths();
    const userId = await this.userOfCase(caseRef);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const { user, banCase } = await this.lockCase(tx, userId, caseRef);
      if (
        banCase.status === 'TERMINATED' &&
        user.accountStatus === 'TERMINATED'
      ) {
        return 'already_terminated' as const;
      }
      if (user.role === 'ADMIN') {
        throw refusal(
          409,
          'TARGET_IS_ADMIN',
          'An administrator cannot be terminated'
        );
      }
      if (
        user.accountStatus !== 'BANNED' ||
        !OPEN_CASE.includes(banCase.status)
      ) {
        throw refusal(
          409,
          'NOT_BANNED',
          'Only a banned account can be terminated'
        );
      }

      const now = new Date();
      await tx.user.update({
        where: { id: userId },
        data: { accountStatus: 'TERMINATED', isActive: false },
      });
      const openRequest = {
        in: [DELETION_STATUS.PENDING, DELETION_STATUS.CONFIRMED],
      };
      const deletionRequests = await tx.accountDeletionRequest.findMany({
        where: { userId, status: openRequest },
        select: { id: true, status: true },
      });
      await tx.accountDeletionRequest.updateMany({
        where: {
          id: { in: deletionRequests.map((request) => request.id) },
          status: openRequest,
        },
        data: { status: DELETION_STATUS.CANCELLED, cancelledAt: now },
      });
      const affiliate = await tx.affiliateProfile.findUnique({
        where: { userId },
        select: { status: true },
      });
      if (affiliate && affiliate.status !== 'INACTIVE') {
        await tx.affiliateProfile.update({
          where: { userId },
          data: { status: 'INACTIVE' },
        });
      }
      // A reseller profile stays SUSPENDED: the contract has its own termination and notice.
      const priorStatuses: PriorStatuses = {
        ...(banCase.priorStatuses as unknown as PriorStatuses),
        terminate: {
          isActive: user.isActive,
          affiliate: affiliate?.status ?? null,
          deletionRequests,
        },
      };
      await tx.userBanCase.update({
        where: { ref: caseRef },
        data: {
          status: 'TERMINATED',
          resolution: 'TERMINATED',
          resolvedAt: now,
          resolvedBy: adminId,
          resolutionNote: reason,
          undoUntil: new Date(now.getTime() + undoHours * 3_600_000),
          priorStatuses: priorStatuses as unknown as Prisma.InputJsonObject,
          version: { increment: 1 },
        },
      });
      const retainUntil = new Date(now);
      retainUntil.setUTCMonth(retainUntil.getUTCMonth() + signalMonths);
      await tx.securitySignal.updateMany({
        where: { caseId: banCase.id },
        data: { retainUntil },
      });
      await this.record(tx, {
        userId,
        caseId: banCase.id,
        caseRef,
        event: 'USER_TERMINATED',
        actorType: 'ADMIN',
        actorId: adminId,
        action: 'TERMINATE',
        // The proof itself is never stored or logged.
        detail: { reason, stepUp: true, billing: 'not_changed' },
      });
      return 'terminated' as const;
    });

    return { outcome, caseRef, gate: await this.syncGate(userId) };
  }

  /** TERMINATED back to BANNED inside the window. The case is open again; no new event goes out. */
  async undoTerminate(input: {
    caseRef: string;
    adminId: string;
    stepUpToken?: string;
  }): Promise<CaseResult<'restored_to_banned'>> {
    const { caseRef, adminId } = input;
    this.requireStepUp(input.stepUpToken);
    const userId = await this.userOfCase(caseRef);

    await this.prisma.$transaction(async (tx) => {
      const { user, banCase } = await this.lockCase(tx, userId, caseRef);
      if (
        banCase.status !== 'TERMINATED' ||
        user.accountStatus !== 'TERMINATED'
      ) {
        throw refusal(409, 'NOT_TERMINATED', 'This case is not terminated');
      }
      if (!banCase.undoUntil || banCase.undoUntil.getTime() < Date.now()) {
        throw refusal(
          409,
          'UNDO_WINDOW_CLOSED',
          'The time to undo this termination has passed'
        );
      }

      const was = (banCase.priorStatuses as unknown as PriorStatuses).terminate;
      await tx.user.update({
        where: { id: userId },
        data: { accountStatus: 'BANNED', isActive: was?.isActive ?? true },
      });
      // Only those still as terminate left them.
      for (const request of was?.deletionRequests ?? []) {
        await tx.accountDeletionRequest.updateMany({
          where: {
            id: request.id,
            userId,
            status: DELETION_STATUS.CANCELLED,
          },
          data: { status: request.status, cancelledAt: null },
        });
      }
      if (was?.affiliate) {
        await tx.affiliateProfile.updateMany({
          where: { userId, status: 'INACTIVE' },
          data: {
            status:
              was.affiliate as Prisma.AffiliateProfileUpdateInput['status'],
          },
        });
      }
      await tx.userBanCase.update({
        where: { ref: caseRef },
        data: {
          status: 'OPEN',
          resolution: null,
          resolvedAt: null,
          resolvedBy: null,
          resolutionNote: null,
          undoUntil: null,
          version: { increment: 1 },
        },
      });
      await tx.userBanAuditLog.create({
        data: {
          caseId: banCase.id,
          actorType: 'ADMIN',
          actorId: adminId,
          action: 'UNDO_TERMINATE',
          detail: { stepUp: true },
        },
      });
    });

    return {
      outcome: 'restored_to_banned',
      caseRef,
      gate: await this.syncGate(userId),
    };
  }

  private requireStepUp(token: string | undefined): void {
    if (!token) {
      throw ubRefusal('STEP_UP_REQUIRED', 'This action needs a step-up proof');
    }
  }

  private async lockUser(tx: Tx, userId: string) {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    return tx.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        tier: true,
        accountStatus: true,
        isActive: true,
      },
    });
  }

  private async userOfCase(caseRef: string): Promise<string> {
    const found = await this.prisma.userBanCase.findUnique({
      where: { ref: caseRef },
      select: { userId: true },
    });
    if (!found) throw refusal(404, 'CASE_NOT_FOUND', 'No such case');
    return found.userId;
  }

  /** The user row is locked first, then the case is read under that lock. */
  private async lockCase(tx: Tx, userId: string, caseRef: string) {
    const user = await this.lockUser(tx, userId);
    const banCase = await tx.userBanCase.findUnique({
      where: { ref: caseRef },
      select: {
        id: true,
        status: true,
        priorStatuses: true,
        undoUntil: true,
      },
    });
    if (!user || !banCase) {
      throw refusal(404, 'CASE_NOT_FOUND', 'No such case');
    }
    return { user, banCase };
  }

  /** A profile an admin had already suspended keeps its own reason and date. */
  private async suspendAffiliate(
    tx: Tx,
    userId: string,
    marker: string,
    now: Date
  ) {
    const profile = await tx.affiliateProfile.findUnique({
      where: { userId },
      select: {
        status: true,
        suspendedAt: true,
        suspensionReason: true,
        pendingCommissions: true,
      },
    });
    if (!profile) return null;
    const changed = profile.status !== 'SUSPENDED';
    if (changed) {
      await tx.affiliateProfile.update({
        where: { userId },
        data: {
          status: 'SUSPENDED',
          suspendedAt: now,
          suspensionReason: marker,
        },
      });
    }
    return { ...profile, changed };
  }

  /** `TERMINATED` is already stronger than suspended, and `reactivate` would undo it if replaced. */
  private async suspendReseller(
    tx: Tx,
    userId: string,
    marker: string,
    now: Date
  ) {
    const profile = await this.resellers.read(tx, userId);
    if (!profile) return null;
    const changed =
      profile.status !== 'SUSPENDED' && profile.status !== 'TERMINATED';
    if (changed) {
      await this.resellers.write(tx, userId, {
        status: 'SUSPENDED',
        suspendedAt: now,
        suspensionReason: marker,
      });
    }
    return { ...profile, changed };
  }

  /** Restores only what this ban set and nobody has changed since. */
  private async restoreProfiles(
    tx: Tx,
    userId: string,
    caseRef: string,
    prior: PriorStatuses
  ): Promise<void> {
    const marker = `USER_BAN:${caseRef}`;
    const { affiliate, reseller } = prior;
    if (affiliate?.changed) {
      await tx.affiliateProfile.updateMany({
        where: { userId, status: 'SUSPENDED', suspensionReason: marker },
        data: {
          status:
            affiliate.status as Prisma.AffiliateProfileUpdateInput['status'],
          suspendedAt: asDate(affiliate.suspendedAt),
          suspensionReason: affiliate.suspensionReason,
        },
      });
    }
    if (reseller?.changed) {
      const current = await this.resellers.read(tx, userId);
      if (
        current?.status === 'SUSPENDED' &&
        current.suspensionReason === marker
      ) {
        await this.resellers.write(tx, userId, {
          status: reseller.status,
          suspendedAt: asDate(reseller.suspendedAt),
          suspensionReason: reseller.suspensionReason,
        });
      }
    }
  }

  /** The outbox event (delivered by money-service's publisher) and the append-only audit row. */
  private async record(
    tx: Tx,
    entry: {
      userId: string;
      caseId: string;
      caseRef: string;
      event: 'USER_BANNED' | 'USER_UNBANNED' | 'USER_TERMINATED';
      actorType: 'ADMIN' | 'SYSTEM';
      actorId: string | null;
      action: 'BAN_APPLIED' | 'UNBAN' | 'TERMINATE';
      detail: Prisma.InputJsonObject;
    }
  ): Promise<void> {
    await tx.outboxEvent.create({
      data: {
        aggregateType: 'User',
        aggregateId: entry.userId,
        eventType: entry.event,
        payload: { caseId: entry.caseId, caseRef: entry.caseRef },
      },
    });
    await tx.userBanAuditLog.create({
      data: {
        caseId: entry.caseId,
        actorType: entry.actorType,
        actorId: entry.actorId,
        action: entry.action,
        detail: entry.detail,
      },
    });
  }

  private async syncGate(userId: string): Promise<GateResult> {
    try {
      await this.gate.sync(userId, { clearLatch: true });
      return 'synced';
    } catch (error) {
      // The id is the account's row id, not an identifier of the person.
      this.logger.error('BAN_GATE_WRITE_FAILED: the database stands', {
        userId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return 'failed';
    }
  }
}
