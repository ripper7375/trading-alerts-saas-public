/**
 * Remittance agents (Milestone 3): onboarding, credit review, status and rail accounts.
 *
 * An agent starts as an APPLICANT with an empty wallet and no credit tier (`REJECTED` until a
 * review approves one). Activation needs an approved review and an ACTIVE account with two-factor
 * authentication on, because every agent money action steps up with a TOTP code.
 *
 * Personal data (KYC details, account numbers) is encrypted before it is stored and only leaves as
 * a masked label, except the one Step-Up `reveal` an admin needs to send the micro-test.
 *
 * @module remittance/remittance-agent.service
 */

import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { isUniqueConstraintError } from '../common/prisma-errors.util';
import { PrismaService } from '../prisma/prisma.service';

import {
  assertNotOwnAccount,
  conflict,
  maskIdentifier,
  notFound,
  writeAudit,
  ZERO,
} from './remittance-common';
import {
  decryptRemittanceDetails,
  encryptRemittanceDetails,
} from './remittance-details-crypto';
import { ledgerDrift } from './remittance-ledger';
import type {
  AgentCreate,
  AgentRailAccountInput,
  AgentStatusInput,
  CreditReviewInput,
  RailAccountAdminInput,
} from './remittance.schemas';

/** The lowest static score each tier may be approved at (design section 7). */
export const TIER_MIN_SCORE = { A: 80, B: 65, C: 50 } as const;

const TIER_OF_DECISION = {
  APPROVED_A: 'A',
  APPROVED_B: 'B',
  APPROVED_C: 'C',
} as const;

/** Everything about an agent except the encrypted KYC blob. */
const AGENT_VIEW = {
  id: true,
  userId: true,
  agentHandle: true,
  countryCode: true,
  legalName: true,
  entityName: true,
  status: true,
  creditTier: true,
  staticScore: true,
  dynamicScore: true,
  isOnline: true,
  acceptsOffHours: true,
  slaPaused: true,
  adminPaused: true,
  timezone: true,
  operatingHoursJson: true,
  holidaysJson: true,
  maxConcurrentTickets: true,
  hardCapPendingUsdt: true,
  replenishThresholdUsdt: true,
  clawbackHoldDays: true,
  terminationNoticeAt: true,
  terminationEffectiveAt: true,
  agreementTemplateVersion: true,
  agreementLang: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** A rail account as it is shown: the number only as its masked label. */
const RAIL_ACCOUNT_VIEW = {
  id: true,
  agentId: true,
  countryCode: true,
  railCode: true,
  bankOrWalletName: true,
  holderNameLegal: true,
  displayLabelMasked: true,
  kycTierLabel: true,
  accountAgeMonths: true,
  dailyReceiveLimitLocal: true,
  monthlyReceiveLimitLocal: true,
  status: true,
  microTestVerifiedAt: true,
  createdAt: true,
} as const;

@Injectable()
export class RemittanceAgentService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.remittanceAgent.findMany({
      select: { ...AGENT_VIEW, wallet: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async detail(agentId: string) {
    const agent = await this.prisma.remittanceAgent.findUnique({
      where: { id: agentId },
      select: {
        ...AGENT_VIEW,
        wallet: true,
        railAccounts: { select: RAIL_ACCOUNT_VIEW },
        creditReviews: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!agent) throw notFound('Agent');
    return {
      ...agent,
      ledgerDrift: agent.wallet ? await ledgerDrift(this.prisma, agentId) : [],
    };
  }

  async create(adminId: string, input: AgentCreate) {
    const user = await this.prisma.user.findUnique({
      where: { email: input.userEmail },
      select: {
        id: true,
        accountStatus: true,
        isActive: true,
        deletedAt: true,
      },
    });
    if (!user) throw notFound('User');
    assertNotOwnAccount(adminId, user.id);
    if (
      user.accountStatus !== 'ACTIVE' ||
      user.isActive !== true ||
      user.deletedAt !== null
    ) {
      throw conflict(
        'REMITTANCE_AGENT_ACCOUNT_NOT_ACTIVE',
        "The user's account is not active"
      );
    }
    const country = await this.prisma.remittanceCountryConfig.findUnique({
      where: { countryCode: input.countryCode },
      select: { countryCode: true },
    });
    if (!country) {
      throw conflict(
        'REMITTANCE_COUNTRY_NOT_CONFIGURED',
        'Configure the country first'
      );
    }

    const kycDetailsEncrypted = input.kycDetails
      ? encryptRemittanceDetails(input.kycDetails)
      : null;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const agent = await tx.remittanceAgent.create({
          data: {
            userId: user.id,
            agentHandle: input.agentHandle,
            countryCode: input.countryCode,
            legalName: input.legalName,
            entityName: input.entityName,
            status: 'APPLICANT',
            // No tier until a review approves one.
            creditTier: 'REJECTED',
            staticScore: 0,
            dynamicScore: 0,
            timezone: input.timezone,
            operatingHoursJson: input.operatingHours as Prisma.InputJsonObject,
            holidaysJson: input.holidays,
            maxConcurrentTickets: input.maxConcurrentTickets,
            hardCapPendingUsdt: input.hardCapPendingUsdt,
            replenishThresholdUsdt: input.replenishThresholdUsdt,
            fairnessDeficitUsd: ZERO,
            completedVolumeUsd30d: ZERO,
            clawbackHoldDays: input.clawbackHoldDays,
            agreementTemplateVersion: input.agreementTemplateVersion,
            agreementLang: input.agreementLang,
            kycDetailsEncrypted,
          },
          select: AGENT_VIEW,
        });
        await tx.remittanceAgentWallet.create({
          data: {
            agentId: agent.id,
            lockedDepositUsdt: ZERO,
            availableFloatUsdt: ZERO,
            pendingReservedUsdt: ZERO,
            unpaidCommissionMemoUsd: ZERO,
          },
        });
        await writeAudit(tx, {
          actorRole: 'ADMIN',
          actorId: adminId,
          action: 'AGENT_CREATED',
          entityType: 'RemittanceAgent',
          entityId: agent.id,
          after: {
            userId: user.id,
            countryCode: input.countryCode,
            agentHandle: input.agentHandle,
          },
        });
        return agent;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw conflict(
          'REMITTANCE_AGENT_EXISTS',
          'This user is already an agent, or the handle is taken'
        );
      }
      throw error;
    }
  }

  async recordCreditReview(
    adminId: string,
    agentId: string,
    input: CreditReviewInput
  ) {
    return this.prisma.$transaction(async (tx) => {
      const agent = await tx.remittanceAgent.findUnique({
        where: { id: agentId },
        select: {
          userId: true,
          status: true,
          creditTier: true,
          staticScore: true,
        },
      });
      if (!agent) throw notFound('Agent');
      assertNotOwnAccount(adminId, agent.userId);

      const tier =
        input.decision === 'HOLD'
          ? undefined
          : input.decision === 'REJECT'
            ? 'REJECTED'
            : TIER_OF_DECISION[input.decision];
      if (tier === 'A' || tier === 'B' || tier === 'C') {
        const score = input.staticScore ?? agent.staticScore;
        if (score < TIER_MIN_SCORE[tier]) {
          throw new BadRequestException({
            error: `Tier ${tier} needs a score of at least ${TIER_MIN_SCORE[tier]}`,
            code: 'REMITTANCE_SCORE_TOO_LOW',
          });
        }
      }

      const review = await tx.remittanceAgentCreditReview.create({
        data: {
          agentId,
          reviewType: input.reviewType,
          staticScore: input.staticScore,
          dynamicScore: input.dynamicScore,
          scoreBreakdownJson: input.scoreBreakdown as Prisma.InputJsonObject,
          creditBureauName: input.creditBureauName,
          bureauRefHash: input.bureauRefHash,
          videoCallCompletedAt: input.videoCallCompletedAt,
          decision: input.decision,
          reviewerAdminId: adminId,
          notes: input.notes,
        },
      });

      // A rejected agent does not stay in business.
      const suspend = tier === 'REJECTED' && agent.status === 'ACTIVE';
      await tx.remittanceAgent.update({
        where: { id: agentId },
        data: {
          creditTier: tier,
          staticScore: input.staticScore,
          dynamicScore: input.dynamicScore,
          ...(suspend ? { status: 'SUSPENDED' } : {}),
        },
      });
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'CREDIT_REVIEWED',
        entityType: 'RemittanceAgent',
        entityId: agentId,
        before: { creditTier: agent.creditTier, status: agent.status },
        after: {
          reviewId: review.id,
          decision: input.decision,
          creditTier: tier ?? agent.creditTier,
          status: suspend ? 'SUSPENDED' : agent.status,
        },
      });
      return review;
    });
  }

  async changeStatus(
    adminId: string,
    agentId: string,
    input: AgentStatusInput
  ) {
    return this.prisma.$transaction(async (tx) => {
      const agent = await tx.remittanceAgent.findUnique({
        where: { id: agentId },
        select: { userId: true, status: true, creditTier: true },
      });
      if (!agent) throw notFound('Agent');
      assertNotOwnAccount(adminId, agent.userId);

      const from: Record<AgentStatusInput['action'], string[]> = {
        activate: ['APPLICANT', 'SUSPENDED'],
        suspend: ['ACTIVE'],
        terminate: ['ACTIVE', 'SUSPENDED'],
      };
      if (!from[input.action].includes(agent.status)) {
        throw conflict(
          'REMITTANCE_AGENT_STATUS_CONFLICT',
          `An agent that is ${agent.status} cannot be ${input.action}d`
        );
      }

      if (input.action === 'activate') {
        if (!['A', 'B', 'C'].includes(agent.creditTier)) {
          throw conflict(
            'REMITTANCE_AGENT_NOT_APPROVED',
            'Record an approving credit review first'
          );
        }
        const user = await tx.user.findUnique({
          where: { id: agent.userId },
          select: {
            accountStatus: true,
            isActive: true,
            deletedAt: true,
            twoFactorEnabled: true,
          },
        });
        if (
          !user ||
          user.accountStatus !== 'ACTIVE' ||
          user.isActive !== true ||
          user.deletedAt !== null
        ) {
          throw conflict(
            'REMITTANCE_AGENT_ACCOUNT_NOT_ACTIVE',
            "The agent's account is not active"
          );
        }
        if (user.twoFactorEnabled !== true) {
          throw conflict(
            'REMITTANCE_AGENT_2FA_REQUIRED',
            'The agent must turn on two-factor authentication first'
          );
        }
      }

      const now = new Date();
      const status = {
        activate: 'ACTIVE',
        suspend: 'SUSPENDED',
        terminate: 'TERMINATING',
      }[input.action];
      // Conditional on the status read above: two admins cannot both move it.
      const moved = await tx.remittanceAgent.updateMany({
        where: { id: agentId, status: agent.status },
        data: {
          status,
          ...(input.action === 'terminate'
            ? {
                terminationNoticeAt: now,
                terminationEffectiveAt: now,
                isOnline: false,
              }
            : {}),
        },
      });
      if (moved.count === 0) {
        throw conflict(
          'REMITTANCE_AGENT_STATUS_CONFLICT',
          'The agent changed in the meantime'
        );
      }
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: `AGENT_${status}`,
        entityType: 'RemittanceAgent',
        entityId: agentId,
        reason: input.reason,
        before: { status: agent.status },
        after: { status },
      });
      return tx.remittanceAgent.findUnique({
        where: { id: agentId },
        select: AGENT_VIEW,
      });
    });
  }

  /** The admin's side of a rail account: micro-test verification, freeze, retire, reveal. */
  async adminRailAccountAction(
    adminId: string,
    agentId: string,
    railAccountId: string,
    input: RailAccountAdminInput
  ) {
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.remittanceAgentRailAccount.findFirst({
        where: { id: railAccountId, agentId },
        include: { agent: { select: { userId: true } } },
      });
      if (!account) throw notFound('Rail account');
      assertNotOwnAccount(adminId, account.agent.userId);

      const audit = (action: string, after?: Prisma.InputJsonObject) =>
        writeAudit(tx, {
          actorRole: 'ADMIN',
          actorId: adminId,
          action,
          entityType: 'RemittanceAgentRailAccount',
          entityId: railAccountId,
          reason: input.reason,
          before: { status: account.status },
          after,
        });

      if (input.action === 'reveal') {
        await audit('RAIL_ACCOUNT_REVEALED');
        return {
          id: account.id,
          accountIdentifier: decryptRemittanceDetails(
            account.accountIdentifierEncrypted
          ) as string,
        };
      }

      const from = {
        verify: ['DRAFT', 'PAUSED', 'FROZEN'],
        freeze: ['DRAFT', 'ACTIVE', 'PAUSED'],
        retire: ['DRAFT', 'ACTIVE', 'PAUSED', 'FROZEN'],
      }[input.action];
      if (!from.includes(account.status)) {
        throw conflict(
          'REMITTANCE_RAIL_ACCOUNT_STATUS_CONFLICT',
          `A rail account that is ${account.status} cannot be changed this way`
        );
      }
      const status = {
        verify: 'ACTIVE',
        freeze: 'FROZEN',
        retire: 'RETIRED',
      }[input.action];
      const updated = await tx.remittanceAgentRailAccount.update({
        where: { id: railAccountId },
        data: {
          status,
          ...(input.action === 'verify'
            ? { microTestVerifiedAt: new Date() }
            : {}),
        },
        select: RAIL_ACCOUNT_VIEW,
      });
      await audit(`RAIL_ACCOUNT_${status}`, { status });
      return updated;
    });
  }

  /** The agent's side: add an account (DRAFT until the admin's micro-test), or pause one. */
  async agentRailAccountAction(
    agent: { id: string; userId: string },
    input: AgentRailAccountInput
  ) {
    if (input.action === 'pause') {
      return this.prisma.$transaction(async (tx) => {
        const moved = await tx.remittanceAgentRailAccount.updateMany({
          where: {
            id: input.railAccountId,
            agentId: agent.id,
            status: { in: ['DRAFT', 'ACTIVE'] },
          },
          data: { status: 'PAUSED' },
        });
        if (moved.count === 0) throw notFound('Rail account');
        await writeAudit(tx, {
          actorRole: 'AGENT',
          actorId: agent.userId,
          action: 'RAIL_ACCOUNT_PAUSED',
          entityType: 'RemittanceAgentRailAccount',
          entityId: input.railAccountId,
          after: { status: 'PAUSED' },
        });
        return tx.remittanceAgentRailAccount.findUnique({
          where: { id: input.railAccountId },
          select: RAIL_ACCOUNT_VIEW,
        });
      });
    }

    const accountIdentifierEncrypted = encryptRemittanceDetails(
      input.accountIdentifier
    );
    const extraMetaEncrypted = input.extraMeta
      ? encryptRemittanceDetails(input.extraMeta)
      : null;

    return this.prisma.$transaction(async (tx) => {
      const owner = await tx.remittanceAgent.findUnique({
        where: { id: agent.id },
        select: { countryCode: true },
      });
      if (!owner) throw notFound('Agent');
      const created = await tx.remittanceAgentRailAccount.create({
        data: {
          agentId: agent.id,
          countryCode: owner.countryCode,
          railCode: input.railCode,
          bankOrWalletName: input.bankOrWalletName,
          holderNameLegal: input.holderNameLegal,
          accountIdentifierEncrypted,
          displayLabelMasked: maskIdentifier(input.accountIdentifier),
          extraMetaEncrypted,
          kycTierLabel: input.kycTierLabel,
          accountAgeMonths: input.accountAgeMonths,
          dailyReceiveLimitLocal: input.dailyReceiveLimitLocal,
          monthlyReceiveLimitLocal: input.monthlyReceiveLimitLocal,
          usedTodayLocal: 0,
          usedMonthLocal: 0,
          status: 'DRAFT',
        },
        select: RAIL_ACCOUNT_VIEW,
      });
      await writeAudit(tx, {
        actorRole: 'AGENT',
        actorId: agent.userId,
        action: 'RAIL_ACCOUNT_ADDED',
        entityType: 'RemittanceAgentRailAccount',
        entityId: created.id,
        after: { status: 'DRAFT', railCode: input.railCode },
      });
      return created;
    });
  }
}
