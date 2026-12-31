/**
 * The only implementation of ban, unban, terminate and its 24-hour undo (design v1.2 §9.2, §9.4,
 * §9.5, §9.6; orders UB-2b and UB-3), and of the administrator's answers to an appeal (UB-4) and
 * to the sign-up guard (UB-5c).
 *
 * Each action is one database transaction that locks the user row first: the state of the account,
 * the revoked sessions, the case, the cascade, the outbox event and the audit row commit together
 * or not at all. Redis is written only after the commit, by `BanGateService`; a failure there is
 * reported as `gate: 'failed'` and the database stands. The outbox delivery retries the write a
 * few times. If those fail too, only repeating the call or `resync` rewrites the keys, so a caller
 * must treat `gate: 'failed'` as unfinished.
 *
 * An action on a case names the version the caller read (`CASE_VERSION_CONFLICT` when it moved on);
 * a call whose target state already holds succeeds whatever its version, so a retry is no conflict.
 *
 * Terminate also puts the ticked identifiers on the sign-up block list, and its undo revokes them,
 * in the same transaction (`blocklist.ts`, order UB-5b).
 *
 * No Stripe call is made here: a ban leaves billing alone, and terminate, its undo and an unban
 * only record what billing has to become and then ask `BanBillingService` for it, after the commit
 * (order UB-3e). The affiliate and reseller cascade is record-first (UB2-8): it sets the profile
 * status and remembers what it was, so an unban restores only what this case set.
 */

import { randomInt } from 'crypto';

import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { BanTrigger, Prisma } from '@prisma/client';
import {
  UB_ERROR_HTTP_STATUS,
  type TerminateBlockKind,
  type UbErrorCode,
} from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

import { DELETION_STATUS } from '../account-deletion/account-deletion.constants';
import { revokeAllUserAccess } from '../account-deletion/revoke-user-access';
import { PrismaService } from '../prisma/prisma.service';

import { BanBillingService, type BillingOutcome } from './ban-billing.service';
import {
  billingForTerminate,
  markPending,
  type BillingState,
} from './ban-billing.state';
import { BanGateService } from './ban-gate.service';
import {
  blockValues,
  candidatesOf,
  writeBlocklist,
  type BlockCandidate,
} from './blocklist';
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
  /** Present when the case has something to do with a subscription. */
  billing?: Exclude<BillingOutcome, 'none'>;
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
    /** An appeal was waiting; the undo gives it back. */
    appealPending?: boolean;
  };
  /** What the ban system has done, or has to do, in Stripe. */
  billing?: BillingState;
}

type Tx = Prisma.TransactionClient;

/** The identifiers not hashed yet need the key ring; without it nothing is terminated. */
function hashIdentifier(text: string): { hash: string; kid: string } {
  try {
    return parseKeyring(process.env).hmacIdentifier(text);
  } catch {
    throw refusal(
      503,
      'BLOCKLIST_UNAVAILABLE',
      'The e-mail address and social account cannot be recorded now. Untick them to terminate.'
    );
  }
}

const OPEN_CASE: readonly string[] = ['OPEN', 'APPEALED'];
const PROBATION_DAYS = 30;
const DAY_MS = 86_400_000;
/** How long an admin's allowance lets a refused address sign up (design §12.4). */
const SIGNUP_ALLOWANCE_DAYS = 7;
/** The console gives a write 15 s. What Stripe has not done by then the worker finishes. */
const BILLING_BUDGET_MS = 8_000;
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

/** The admins' own audit entries: the actions that put no event in the outbox. */
type AdminAuditAction =
  | 'APPEAL_KEPT'
  | 'TERMINATION_REQUESTED'
  | 'TERMINATION_REQUEST_CANCELLED'
  | 'NOTE'
  | 'SIGNUP_ALLOWED'
  | 'BLOCK_ENTRY_REMOVED';

@Injectable()
export class UserBanService {
  private readonly logger = new Logger(UserBanService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: UserBanConfigService,
    private readonly gate: BanGateService,
    private readonly resellers: ResellerProfileStore,
    private readonly billing: BanBillingService
  ) {}

  /**
   * A ban by an administrator: not gated by `user_ban.mode`, which governs detection only. An
   * affiliate or reseller is banned like anyone: the ban suspends the profile, which holds their
   * money.
   */
  manualBan(input: {
    userId: string;
    adminId: string;
    reason: string;
  }): Promise<BanResult> {
    return this.apply({
      userId: input.userId,
      actor: { type: 'ADMIN', id: input.adminId },
      trigger: 'MANUAL_ADMIN',
      mode: 'manual',
      summary: `Manual ban: ${input.reason}`,
      reason: input.reason,
    });
  }

  /**
   * The ban itself, for the detection engine (UB-6). It looks at neither `user_ban.mode` nor
   * `ub:kill`: a `SYSTEM` caller must check both.
   */
  ban(command: BanCommand): Promise<BanResult> {
    return this.apply(command);
  }

  private async apply(command: BanCommand): Promise<BanResult> {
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
    expectedVersion: number;
    note?: string;
  }): Promise<CaseResult<'unbanned' | 'already_active'>> {
    const { caseRef, adminId } = input;
    const userId = await this.userOfCase(caseRef);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const { user, banCase } = await this.lockCase(tx, userId, caseRef);
      if (banCase.status === 'UNBANNED' && user.accountStatus === 'ACTIVE') {
        return 'already_active' as const;
      }
      this.requireVersion(banCase.version, input.expectedVersion);
      if (user.accountStatus === 'TERMINATED') {
        throw ubRefusal(
          'ACCOUNT_TERMINATED',
          'A terminated account is restored by undoing the termination'
        );
      }
      if (!OPEN_CASE.includes(banCase.status)) {
        throw refusal(409, 'CASE_NOT_OPEN', 'This case is already closed');
      }

      const now = new Date();
      const prior = banCase.priorStatuses as unknown as PriorStatuses;
      await tx.user.update({
        where: { id: userId },
        data: { accountStatus: 'ACTIVE' },
      });
      await this.answerAppeal(tx, banCase.id, adminId, now);
      await this.restoreProfiles(tx, userId, caseRef, prior);
      await tx.userBanCase.update({
        where: { ref: caseRef },
        data: {
          status: 'UNBANNED',
          resolution: 'UNBANNED',
          resolvedAt: now,
          resolvedBy: adminId,
          resolutionNote: input.note ?? null,
          probationUntil: new Date(now.getTime() + PROBATION_DAYS * DAY_MS),
          terminationRequestedBy: null,
          terminationRequestedAt: null,
          version: { increment: 1 },
          ...(prior.billing && {
            priorStatuses: {
              ...prior,
              billing: { ...markPending(prior.billing), pauseWanted: false },
            } as unknown as Prisma.InputJsonObject,
          }),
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

    const gate = await this.syncGate(userId);
    return {
      outcome,
      caseRef,
      gate,
      ...(outcome === 'unbanned' ? await this.applyBilling(caseRef) : {}),
    };
  }

  /**
   * The administrator read the appeal and the suspension stays (order UB-4, K4). The account and
   * the case keep their state; only the appeal is answered. A repeat changes and tells nothing.
   */
  async keepSuspended(input: {
    caseRef: string;
    adminId: string;
    expectedVersion: number;
    note?: string;
  }): Promise<{ outcome: 'kept' | 'already_kept'; caseRef: string }> {
    const { caseRef, adminId } = input;
    const userId = await this.userOfCase(caseRef);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const { user, banCase } = await this.lockCase(tx, userId, caseRef);
      const appeal = await tx.userBanAppeal.findUnique({
        where: { caseId: banCase.id },
        select: { status: true },
      });
      const open =
        user.accountStatus === 'BANNED' && OPEN_CASE.includes(banCase.status);
      if (open && appeal?.status === 'REVIEWED') return 'already_kept' as const;
      this.requireVersion(banCase.version, input.expectedVersion);
      if (!open) {
        throw refusal(409, 'NOT_BANNED', 'This account is no longer suspended');
      }
      if (!appeal) {
        throw refusal(409, 'NO_WAITING_APPEAL', 'No appeal is waiting');
      }

      await this.answerAppeal(tx, banCase.id, adminId, new Date());
      await tx.userBanCase.update({
        where: { ref: caseRef },
        data: { version: { increment: 1 } },
      });
      await this.record(tx, {
        userId,
        caseId: banCase.id,
        caseRef,
        event: 'USER_APPEAL_KEPT',
        actorType: 'ADMIN',
        actorId: adminId,
        action: 'APPEAL_KEPT',
        detail: { note: input.note ?? null },
      });
      return 'kept' as const;
    });

    return { outcome, caseRef };
  }

  /** What Terminate can put on the sign-up block list, with how many others use each. */
  async blockCandidates(input: {
    caseRef: string;
  }): Promise<{ candidates: BlockCandidate[] }> {
    const userId = await this.userOfCase(input.caseRef);
    const values = await this.prisma.$transaction((tx) =>
      blockValues(tx, userId)
    );
    return { candidates: candidatesOf(values) };
  }

  /**
   * Permanent closure of a banned account, undoable for `terminate.undo_hours`. `UserBanStepUpGuard`
   * verifies the step-up; here only its presence and the typed reference are checked.
   *
   * With `terminate.required_approvals = 2` the first call records a request (`requested`) and a
   * DIFFERENT admin's call terminates. The rule is ignored, with a warning, while fewer than two
   * admins could take part.
   */
  async terminate(input: {
    caseRef: string;
    adminId: string;
    reason: string;
    confirmation: string;
    expectedVersion: number;
    stepUpToken?: string;
    /** The kinds ticked for the sign-up block list; with two approvals, the approver's. */
    block?: readonly TerminateBlockKind[];
  }): Promise<CaseResult<'terminated' | 'already_terminated' | 'requested'>> {
    const { caseRef, adminId, reason, block = [] } = input;
    this.requireStepUp(input.stepUpToken);
    if (input.confirmation.trim() !== `TERMINATE ${caseRef}`) {
      throw refusal(
        400,
        'CONFIRMATION_MISMATCH',
        'Type TERMINATE and the case reference to confirm'
      );
    }
    const allowed = await this.config.terminateAllowedAdminIds();
    if (allowed.size > 0 && !allowed.has(adminId)) {
      throw refusal(
        403,
        'ADMIN_NOT_ALLOWED',
        'You are not one of the administrators who may terminate'
      );
    }
    const approvals = await this.config.terminateRequiredApprovals();
    const undoHours = await this.config.terminateUndoHours();
    const signalMonths = await this.config.signalsTerminatedMonths();
    const ipMonths = await this.config.denylistIpMonths();
    const userId = await this.userOfCase(caseRef);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const { user, banCase } = await this.lockCase(tx, userId, caseRef);
      if (
        banCase.status === 'TERMINATED' &&
        user.accountStatus === 'TERMINATED'
      ) {
        return 'already_terminated' as const;
      }
      this.requireVersion(banCase.version, input.expectedVersion);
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

      const requestedBy = banCase.terminationRequestedBy;
      if (approvals === 2 && (await this.twoPersonApplies(tx, allowed))) {
        if (!requestedBy) {
          await this.requestTermination(tx, {
            caseId: banCase.id,
            caseRef,
            adminId,
            reason,
          });
          return 'requested' as const;
        }
        if (requestedBy === adminId) {
          throw refusal(
            409,
            'SECOND_ADMIN_REQUIRED',
            'Another administrator must approve this termination'
          );
        }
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
      const subscription = await tx.subscription.findUnique({
        where: { userId },
        select: { status: true, stripeSubscriptionId: true },
      });
      const recorded = banCase.priorStatuses as unknown as PriorStatuses;
      const billing = billingForTerminate(recorded.billing, subscription);
      const renews =
        !!subscription?.stripeSubscriptionId &&
        subscription.status !== 'CANCELED';
      const appealPending = await this.answerAppeal(
        tx,
        banCase.id,
        adminId,
        now
      );
      // A reseller profile stays SUSPENDED: the contract has its own termination and notice.
      const priorStatuses: PriorStatuses = {
        ...recorded,
        ...(billing && { billing }),
        terminate: {
          isActive: user.isActive,
          affiliate: affiliate?.status ?? null,
          deletionRequests,
          appealPending,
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
      const blocked = block.length
        ? await writeBlocklist(tx, {
            values: await blockValues(tx, userId, now),
            ticked: block,
            caseId: banCase.id,
            adminId,
            now,
            ipMonths,
            hash: hashIdentifier,
          })
        : [];
      await this.record(tx, {
        userId,
        caseId: banCase.id,
        caseRef,
        event: 'USER_TERMINATED',
        actorType: 'ADMIN',
        actorId: adminId,
        action: 'TERMINATE',
        // The proof itself is never stored or logged.
        detail: {
          reason,
          stepUp: true,
          billing: renews ? 'stop_renewal' : 'none',
          ...(requestedBy ? { requestedBy } : {}),
          ...(blocked.length ? { blocked } : {}),
        },
      });
      return 'terminated' as const;
    });

    const gate = await this.syncGate(userId);
    return {
      outcome,
      caseRef,
      gate,
      ...(outcome === 'terminated' ? await this.applyBilling(caseRef) : {}),
    };
  }

  /** Withdraw a request for termination that nobody has approved. Any admin may. */
  async cancelTerminationRequest(input: {
    caseRef: string;
    adminId: string;
    expectedVersion: number;
  }): Promise<{ outcome: 'cancelled'; caseRef: string }> {
    const { caseRef, adminId } = input;
    const userId = await this.userOfCase(caseRef);

    await this.prisma.$transaction(async (tx) => {
      const { banCase } = await this.lockCase(tx, userId, caseRef);
      const open = OPEN_CASE.includes(banCase.status);
      if (open && !banCase.terminationRequestedBy) return;
      this.requireVersion(banCase.version, input.expectedVersion);
      if (!open) {
        throw refusal(409, 'CASE_NOT_OPEN', 'This case is already closed');
      }
      await tx.userBanCase.update({
        where: { ref: caseRef },
        data: {
          terminationRequestedBy: null,
          terminationRequestedAt: null,
          version: { increment: 1 },
        },
      });
      await this.adminAudit(tx, {
        caseId: banCase.id,
        adminId,
        action: 'TERMINATION_REQUEST_CANCELLED',
        detail: { requestedBy: banCase.terminationRequestedBy },
      });
    });

    return { outcome: 'cancelled', caseRef };
  }

  /** TERMINATED back to BANNED inside the window. The case is open again; no new event goes out. */
  async undoTerminate(input: {
    caseRef: string;
    adminId: string;
    expectedVersion: number;
    stepUpToken?: string;
  }): Promise<CaseResult<'restored_to_banned'>> {
    const { caseRef, adminId } = input;
    this.requireStepUp(input.stepUpToken);
    const userId = await this.userOfCase(caseRef);

    await this.prisma.$transaction(async (tx) => {
      const { user, banCase } = await this.lockCase(tx, userId, caseRef);
      this.requireVersion(banCase.version, input.expectedVersion);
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

      await tx.blockedIdentity.updateMany({
        where: { caseId: banCase.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedBy: adminId },
      });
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
      if (was?.appealPending) {
        await tx.userBanAppeal.updateMany({
          where: { caseId: banCase.id },
          data: { status: 'PENDING', reviewedAt: null, reviewedBy: null },
        });
      }
      // An appealed case does not go back to "Needs review", answered or not.
      const appeal = await tx.userBanAppeal.findUnique({
        where: { caseId: banCase.id },
        select: { id: true },
      });
      const recorded = banCase.priorStatuses as unknown as PriorStatuses;
      await tx.userBanCase.update({
        where: { ref: caseRef },
        data: {
          ...(recorded.billing && {
            priorStatuses: {
              ...recorded,
              billing: markPending(recorded.billing),
            } as unknown as Prisma.InputJsonObject,
          }),
          status: appeal ? 'APPEALED' : 'OPEN',
          resolution: null,
          resolvedAt: null,
          resolvedBy: null,
          resolutionNote: null,
          undoUntil: null,
          terminationRequestedBy: null,
          terminationRequestedAt: null,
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

    const gate = await this.syncGate(userId);
    return {
      outcome: 'restored_to_banned',
      caseRef,
      gate,
      ...(await this.applyBilling(caseRef)),
    };
  }

  /** Make Redis say what the database says about the case's account. A latch is left alone. */
  async resync(input: {
    caseRef: string;
  }): Promise<{ caseRef: string; gate: GateResult }> {
    const { caseRef } = input;
    const userId = await this.userOfCase(caseRef);
    return {
      caseRef,
      gate: await this.syncGate(userId, { clearLatch: false }),
    };
  }

  /** The first time an admin opens the case. Not a change of the case: its version stays. */
  async markSeen(input: { caseRef: string }): Promise<{ caseRef: string }> {
    const { caseRef } = input;
    await this.userOfCase(caseRef);
    await this.prisma.userBanCase.updateMany({
      where: { ref: caseRef, adminSeenAt: null },
      data: { adminSeenAt: new Date() },
    });
    return { caseRef };
  }

  /** A note in the audit trail. The case does not change, so it has no version to name. */
  async addNote(input: {
    caseRef: string;
    adminId: string;
    text: string;
  }): Promise<{ caseRef: string }> {
    const { caseRef, adminId, text } = input;
    const found = await this.prisma.userBanCase.findUnique({
      where: { ref: caseRef },
      select: { id: true },
    });
    if (!found) throw refusal(404, 'CASE_NOT_FOUND', 'No such case');
    await this.adminAudit(this.prisma, {
      caseId: found.id,
      adminId,
      action: 'NOTE',
      detail: { text },
    });
    return { caseRef };
  }

  /**
   * A person the sign-up guard refused may sign up after all, for a week. The guard matches the
   * allowance on the e-mail hash copied from the record, so nothing about the person is given here.
   * Only an open refusal can be allowed, and only once.
   */
  async allowSignup(input: {
    signupRef: string;
    adminId: string;
    reason: string;
  }): Promise<
    | { outcome: 'allowed'; signupRef: string; expiresAt: string }
    | { outcome: 'already_allowed'; signupRef: string }
  > {
    const { signupRef, adminId, reason } = input;
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.signupBlockEvent.findUnique({
        where: { ref: signupRef },
        select: {
          id: true,
          decision: true,
          caseIds: true,
          emailHash: true,
          didHash: true,
          kid: true,
          status: true,
        },
      });
      if (!event) throw refusal(404, 'SIGNUP_NOT_FOUND', 'No such sign-up');
      if (event.status === 'ALLOWED') {
        return { outcome: 'already_allowed' as const, signupRef };
      }
      if (event.status !== 'OPEN') {
        throw refusal(409, 'SIGNUP_NOT_OPEN', 'This sign-up is closed');
      }
      if (event.decision !== 'BLOCK') {
        throw refusal(409, 'SIGNUP_NOT_BLOCKED', 'This sign-up went through');
      }
      if (!event.emailHash) {
        throw refusal(
          409,
          'SIGNUP_HAS_NO_EMAIL',
          'There is no e-mail address to allow'
        );
      }
      const now = new Date();
      // Of two admins at once, one changes the status and writes the allowance.
      const { count } = await tx.signupBlockEvent.updateMany({
        where: { ref: signupRef, status: 'OPEN' },
        data: { status: 'ALLOWED', handledBy: adminId, handledAt: now },
      });
      if (count === 0) {
        return { outcome: 'already_allowed' as const, signupRef };
      }
      const expiresAt = new Date(
        now.getTime() + SIGNUP_ALLOWANCE_DAYS * DAY_MS
      );
      await tx.signupAllowance.create({
        data: {
          eventId: event.id,
          emailHash: event.emailHash,
          didHash: event.didHash,
          kid: event.kid,
          expiresAt,
          createdBy: adminId,
        },
      });
      // The strongest match comes first: its case carries the entry, the rest are named in it.
      const [caseId, ...others] = event.caseIds;
      const alsoMatched = others.length
        ? await tx.userBanCase.findMany({
            where: { id: { in: others } },
            select: { ref: true },
          })
        : [];
      await this.adminAudit(tx, {
        caseId: caseId ?? null,
        adminId,
        action: 'SIGNUP_ALLOWED',
        detail: {
          signupRef,
          reason,
          ...(alsoMatched.length
            ? { alsoMatched: alsoMatched.map((other) => other.ref) }
            : {}),
        },
      });
      return {
        outcome: 'allowed' as const,
        signupRef,
        expiresAt: expiresAt.toISOString(),
      };
    });
  }

  /** One wrong entry leaves the block list; the rest of its case stays. */
  async removeBlockEntry(input: {
    entryId: string;
    adminId: string;
    reason: string;
    stepUpToken: string;
  }): Promise<{ outcome: 'removed' | 'already_removed' }> {
    const { entryId, adminId, reason } = input;
    this.requireStepUp(input.stepUpToken);
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.blockedIdentity.findUnique({
        where: { id: entryId },
        select: { caseId: true, kind: true },
      });
      if (!entry) {
        throw refusal(404, 'BLOCK_ENTRY_NOT_FOUND', 'No such entry');
      }
      const { count } = await tx.blockedIdentity.updateMany({
        where: { id: entryId, revokedAt: null },
        data: { revokedAt: new Date(), revokedBy: adminId },
      });
      if (count === 0) return { outcome: 'already_removed' as const };
      await this.adminAudit(tx, {
        caseId: entry.caseId,
        adminId,
        action: 'BLOCK_ENTRY_REMOVED',
        // Never the value: it identifies a person.
        detail: { kind: entry.kind, reason, stepUp: true },
      });
      return { outcome: 'removed' as const };
    });
  }

  /** After the commit: a case action never fails or waits long because Stripe does. */
  private async applyBilling(
    caseRef: string
  ): Promise<{ billing?: Exclude<BillingOutcome, 'none'> }> {
    let timer: NodeJS.Timeout | undefined;
    const outcome = await Promise.race([
      this.billing.reconcile(caseRef),
      new Promise<BillingOutcome>((resolve) => {
        timer = setTimeout(() => resolve('pending'), BILLING_BUDGET_MS);
      }),
    ]);
    clearTimeout(timer);
    return outcome === 'none' ? {} : { billing: outcome };
  }

  /** Marks a waiting appeal as answered. True when one was waiting. */
  private async answerAppeal(
    tx: Tx,
    caseId: string,
    adminId: string,
    now: Date
  ): Promise<boolean> {
    const { count } = await tx.userBanAppeal.updateMany({
      where: { caseId, status: 'PENDING' },
      data: { status: 'REVIEWED', reviewedAt: now, reviewedBy: adminId },
    });
    return count > 0;
  }

  private requireVersion(actual: number, expected: number): void {
    if (actual !== expected) {
      throw ubRefusal(
        'CASE_VERSION_CONFLICT',
        'This case has changed. Reload it and try again'
      );
    }
  }

  /** Are there two admins who could request and approve? (role, active, 2FA, the allowed list) */
  private async twoPersonApplies(
    tx: Tx,
    allowed: ReadonlySet<string>
  ): Promise<boolean> {
    const eligible = await tx.user.findMany({
      where: {
        role: 'ADMIN',
        isActive: true,
        deletedAt: null,
        twoFactorEnabled: true,
        ...(allowed.size > 0 ? { id: { in: [...allowed] } } : {}),
      },
      select: { id: true },
    });
    if (eligible.length >= 2) return true;
    this.logger.warn(
      'terminate.required_approvals is 2 but fewer than two admins are eligible: the rule is ignored'
    );
    return false;
  }

  private async requestTermination(
    tx: Tx,
    request: {
      caseId: string;
      caseRef: string;
      adminId: string;
      reason: string;
    }
  ): Promise<void> {
    await tx.userBanCase.update({
      where: { ref: request.caseRef },
      data: {
        terminationRequestedBy: request.adminId,
        terminationRequestedAt: new Date(),
        version: { increment: 1 },
      },
    });
    await this.adminAudit(tx, {
      caseId: request.caseId,
      adminId: request.adminId,
      action: 'TERMINATION_REQUESTED',
      detail: { reason: request.reason, stepUp: true },
    });
  }

  private async adminAudit(
    client: Pick<Tx, 'userBanAuditLog'>,
    entry: {
      caseId: string | null;
      adminId: string;
      action: AdminAuditAction;
      detail: Prisma.InputJsonObject;
    }
  ): Promise<void> {
    await client.userBanAuditLog.create({
      data: {
        caseId: entry.caseId,
        actorType: 'ADMIN',
        actorId: entry.adminId,
        action: entry.action,
        detail: entry.detail,
      },
    });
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
        version: true,
        terminationRequestedBy: true,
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
      event:
        | 'USER_BANNED'
        | 'USER_UNBANNED'
        | 'USER_TERMINATED'
        | 'USER_APPEAL_KEPT';
      actorType: 'ADMIN' | 'SYSTEM';
      actorId: string | null;
      action: 'BAN_APPLIED' | 'UNBAN' | 'TERMINATE' | 'APPEAL_KEPT';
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

  private async syncGate(
    userId: string,
    options: { clearLatch: boolean } = { clearLatch: true }
  ): Promise<GateResult> {
    try {
      await this.gate.sync(userId, options);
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
