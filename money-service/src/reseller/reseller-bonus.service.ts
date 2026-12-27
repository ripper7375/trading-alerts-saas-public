/**
 * The Step-Up View Bonus decision (Milestone 4, design 5.3.C, Clauses 5.2 and 5.3).
 *
 * One endpoint moves a Day-30 claim through its whole review: `UNDER_REVIEW`, `APPROVE`, `PAY`,
 * `REJECT`. It runs HERE, behind JwtAuthGuard + AdminGuard + StepUpGuard, and nowhere else: the
 * monolith validates the body and forwards, with no local fallback.
 *
 * The rules live in this one place and the Postgres CHECKs of the Milestone 1 migration back them
 * up (`ResellerViewBonusClaim_cap_chk`: 0 <= bonus <= cap; `_paid_chk`: PAID needs `paidAt` and
 * `payoutReference`; the partial unique index on `payoutReference`):
 *
 *  - The bonus is `min(floor(verifiedViews / 1000) * rate, cap)` computed in INTEGER CENTS from the
 *    rate and cap stamped on the claim at creation (never a constant, never a float USD product).
 *  - APPROVE and PAY need `botCheckPassed`, and for a claim stamped `VIEWS_AND_GEO` also
 *    `geoVerified`: the target-country share meeting the contract's `minGeoSharePct` (compared in
 *    hundredths of a percent). A `VIEWS_ONLY` claim needs no share (View Bonus v2 M1); the stamp,
 *    not this service, says which, because money-service never sees the video's platform.
 *  - APPROVE sets `payoutDueAt` from the contract's `bonusPayoutTerms` (`payout-due.ts`).
 *  - PAY also needs the W-8BEN gate (`taxDocStatus` VERIFIED or NOT_REQUIRED), a Skrill, Wise or
 *    USDT/TRC-20 method (USDT only to a registered `payoutWalletTrc20`), a payout reference that
 *    no other claim used (for USDT the TXID), and the payment date.
 *  - Every transition is a conditional `updateMany` (`count === 1`) inside one transaction with its
 *    `ResellerAuditLog` row: a refusal or a lost race leaves nothing behind.
 *  - View Bonus v2 M4: a claim linked to a monthly Wise payout item is paid by Wise's webhook only
 *    (PAY and REJECT refused); while a transfer of the reseller is `bounced_back` (money neither
 *    delivered nor refunded) no manual PAY is taken, and a batched transfer's reference cannot be
 *    typed again.
 *  - View Bonus v2 M2: `batchApproveBonusClaims` approves up to 50 claims under one Step-Up token,
 *    APPROVE only, each with the values the admin saw; a claim whose stored values or state moved is
 *    skipped. A recording claim has no `reportedOrganicViews` (nothing is typed).
 */

import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { payoutDueAtFor } from './payout-due';
import { centsToDecimalString, toCents } from './reseller-admin.service';
import {
  BONUS_CLAIM_STATUS,
  BONUS_GEO_MODE_VIEWS_ONLY,
  RESELLER_AUDIT_ACTION,
  RESELLER_TX_OPTIONS,
  TAX_DOC_PAYABLE,
  USDT_TRC20_METHOD,
} from './reseller.constants';
import { isResellerActive, resellerOnHold } from './reseller-hold';
import { WISE_BOUNCED_STATE } from './wise-payout/reseller-wise.constants';

export type BonusDecisionAction = 'UNDER_REVIEW' | 'APPROVE' | 'PAY' | 'REJECT';

export interface DecideBonusClaimInput {
  claimId: string;
  adminId: string;
  action: BonusDecisionAction;
  verifiedOrganicViews?: number;
  /** Share of the views from the contract's target countries, in percent (at most 2 decimals). */
  targetGeoSharePct?: number;
  botCheckPassed?: boolean;
  payoutMethod?: 'SKRILL' | 'WISE' | 'USDT_TRC20';
  payoutReference?: string;
  paidAt?: Date;
  rejectReason?: string;
  /**
   * Batch approval: the reviewed numbers are what the admin SAW, so a claim whose stored numbers
   * differ from them is refused (`CLAIM_VALUES_CHANGED`) instead of silently overwritten.
   */
  batch?: boolean;
}

export interface BatchApproveRow {
  claimId: string;
  expectedViews: number;
  expectedTargetGeoSharePct?: number;
  expectedBotCheckPassed: boolean;
}

export interface BatchApproveResult {
  approved: Array<{
    claimId: string;
    calculatedBonusUsd: string | null;
    payoutDueAt: string | null;
  }>;
  skipped: Array<{ claimId: string; code: string }>;
}

export interface DecideBonusClaimResult {
  claimId: string;
  status: 'UNDER_REVIEW' | 'APPROVED' | 'PAID' | 'REJECTED';
  calculatedBonusUsd: string | null;
  geoVerified: boolean;
  botCheckPassed: boolean;
  payoutDueAt: string | null;
}

/** States each action may start from. A claim held `UNDER_REVIEW` by a breach is decided here. */
const FROM_STATES: Record<BonusDecisionAction, readonly string[]> = {
  UNDER_REVIEW: [BONUS_CLAIM_STATUS.SUBMITTED],
  APPROVE: [BONUS_CLAIM_STATUS.SUBMITTED, BONUS_CLAIM_STATUS.UNDER_REVIEW],
  PAY: [
    BONUS_CLAIM_STATUS.SUBMITTED,
    BONUS_CLAIM_STATUS.UNDER_REVIEW,
    BONUS_CLAIM_STATUS.APPROVED,
  ],
  REJECT: [
    BONUS_CLAIM_STATUS.SUBMITTED,
    BONUS_CLAIM_STATUS.UNDER_REVIEW,
    BONUS_CLAIM_STATUS.APPROVED,
  ],
};

/** Hundredths of a percent of a Decimal(5,2) / number (exact for 2-decimal values). */
const hundredths = (value: { toString(): string } | number): number =>
  toCents(value);

/**
 * `min(floor(views / 1000) * rateCents, capCents)`: integer arithmetic only. Exported for the
 * unit tests; the rate and cap are the claim's stamped snapshot.
 */
export function computeBonusCents(input: {
  verifiedOrganicViews: number;
  rateCents: number;
  capCents: number;
}): number {
  if (
    !Number.isInteger(input.verifiedOrganicViews) ||
    input.verifiedOrganicViews < 0
  ) {
    throw new RangeError('verifiedOrganicViews must be a non-negative integer');
  }
  const fullThousands = Math.floor(input.verifiedOrganicViews / 1000);
  return Math.min(fullThousands * input.rateCents, input.capCents);
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

@Injectable()
export class ResellerBonusService {
  private readonly logger = new Logger(ResellerBonusService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * One APPROVE per row, each in its own transaction, so a refused or raced claim never rolls the
   * others back. Never pays: the action is fixed here, not taken from the caller.
   */
  async batchApproveBonusClaims(input: {
    adminId: string;
    claims: BatchApproveRow[];
  }): Promise<BatchApproveResult> {
    const result: BatchApproveResult = { approved: [], skipped: [] };
    for (const row of input.claims) {
      try {
        const decided = await this.decideBonusClaim({
          claimId: row.claimId,
          adminId: input.adminId,
          action: 'APPROVE',
          verifiedOrganicViews: row.expectedViews,
          ...(row.expectedTargetGeoSharePct === undefined
            ? {}
            : { targetGeoSharePct: row.expectedTargetGeoSharePct }),
          botCheckPassed: row.expectedBotCheckPassed,
          batch: true,
        });
        result.approved.push({
          claimId: row.claimId,
          calculatedBonusUsd: decided.calculatedBonusUsd,
          payoutDueAt: decided.payoutDueAt,
        });
      } catch (error) {
        result.skipped.push({
          claimId: row.claimId,
          code: this.skipCode(row.claimId, error),
        });
      }
    }
    return result;
  }

  private skipCode(claimId: string, error: unknown): string {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { code?: unknown } | string;
      if (typeof body === 'object' && typeof body.code === 'string') {
        return body.code;
      }
      if (error.getStatus() === 404) return 'NOT_FOUND';
    }
    this.logger.error(
      `batch approval failed for claim ${claimId}: ${error instanceof Error ? error.name : 'unknown'}`
    );
    return 'INTERNAL_ERROR';
  }

  async decideBonusClaim(
    input: DecideBonusClaimInput
  ): Promise<DecideBonusClaimResult> {
    const now = new Date();

    try {
      return await this.prisma.$transaction(async (tx) => {
        const claim = await tx.resellerViewBonusClaim.findUnique({
          where: { id: input.claimId },
        });
        if (!claim) {
          throw new NotFoundException({ error: 'Bonus claim not found' });
        }
        if (!FROM_STATES[input.action].includes(claim.status)) {
          throw new ConflictException({
            error: 'The claim is not in a state this decision can start from',
            code: 'CLAIM_STATE_INVALID',
            status: claim.status,
          });
        }

        if (input.batch) {
          this.assertUnchanged(claim, input);
        }

        if (
          (input.action === 'PAY' || input.action === 'REJECT') &&
          claim.payoutItemId
        ) {
          throw new ConflictException({
            error:
              'The claim is in a monthly Wise payout batch; cancel the batch first, or wait for Wise',
            code: 'CLAIM_IN_PAYOUT_BATCH',
          });
        }

        if (input.action === 'UNDER_REVIEW') {
          const moved = await tx.resellerViewBonusClaim.updateMany({
            where: {
              id: claim.id,
              status: { in: [...FROM_STATES.UNDER_REVIEW] },
            },
            data: { status: BONUS_CLAIM_STATUS.UNDER_REVIEW },
          });
          this.assertMoved(moved.count);
          await this.audit(
            tx,
            claim,
            input,
            RESELLER_AUDIT_ACTION.BONUS_CLAIM_UNDER_REVIEW,
            {
              from: claim.status,
            }
          );
          return {
            claimId: claim.id,
            status: 'UNDER_REVIEW',
            calculatedBonusUsd: null,
            geoVerified: claim.geoVerified,
            botCheckPassed: claim.botCheckPassed,
            payoutDueAt: null,
          };
        }

        if (input.action === 'REJECT') {
          if (!input.rejectReason) {
            throw new BadRequestException({
              error: 'A rejection needs a reason',
              code: 'INVALID_INPUT',
            });
          }
          const moved = await tx.resellerViewBonusClaim.updateMany({
            where: {
              id: claim.id,
              status: { in: [...FROM_STATES.REJECT] },
              payoutItemId: null,
            },
            data: {
              status: BONUS_CLAIM_STATUS.REJECTED,
              calculatedBonusUsd: null,
              rejectReason: input.rejectReason,
              reviewedBy: input.adminId,
              reviewedAt: now,
              payoutDueAt: null,
            },
          });
          this.assertMoved(moved.count);
          await this.audit(
            tx,
            claim,
            input,
            RESELLER_AUDIT_ACTION.BONUS_CLAIM_REJECTED,
            {
              from: claim.status,
              rejectReason: input.rejectReason,
            }
          );
          return {
            claimId: claim.id,
            status: 'REJECTED',
            calculatedBonusUsd: null,
            geoVerified: claim.geoVerified,
            botCheckPassed: claim.botCheckPassed,
            payoutDueAt: null,
          };
        }

        // APPROVE and PAY: the reviewed numbers, the eligibility gate and the bonus in cents.
        const contract = await tx.resellerContract.findUnique({
          where: { id: claim.contractId },
          select: {
            id: true,
            resellerId: true,
            minGeoSharePct: true,
            bonusPayoutTerms: true,
          },
        });
        if (!contract || contract.resellerId !== claim.resellerId) {
          throw new ConflictException({
            error: 'The claim does not match its contract',
            code: 'CLAIM_CONTRACT_MISMATCH',
          });
        }
        const profile = await tx.resellerProfile.findUnique({
          where: { id: claim.resellerId },
          select: {
            id: true,
            status: true,
            taxDocStatus: true,
            payoutWalletTrc20: true,
          },
        });
        if (!profile) {
          throw new NotFoundException({ error: 'Reseller not found' });
        }

        // Only paying is held: approving or rejecting moves no money.
        if (input.action === 'PAY' && !isResellerActive(profile.status)) {
          throw resellerOnHold(
            'The reseller account is not active; the bonus payment is on hold'
          );
        }

        if (
          input.action === 'PAY' &&
          !(TAX_DOC_PAYABLE as readonly string[]).includes(profile.taxDocStatus)
        ) {
          throw new UnprocessableEntityException({
            error:
              'The reseller tax document (W-8BEN) is not verified; the bonus cannot be paid yet',
            code: 'TAX_DOC_UNVERIFIED',
            taxDocStatus: profile.taxDocStatus,
          });
        }

        // Fail closed: USDT is only ever paid to a wallet registered on the profile.
        if (
          input.action === 'PAY' &&
          input.payoutMethod === USDT_TRC20_METHOD &&
          !profile.payoutWalletTrc20
        ) {
          throw new UnprocessableEntityException({
            error:
              'The reseller has no TRC-20 payout wallet on file; add it before paying in USDT',
            code: 'PAYOUT_WALLET_MISSING',
          });
        }

        const views = input.verifiedOrganicViews ?? claim.verifiedOrganicViews;
        const geoHundredths =
          input.targetGeoSharePct !== undefined
            ? hundredths(input.targetGeoSharePct)
            : claim.targetGeoSharePct !== null
              ? hundredths(claim.targetGeoSharePct)
              : null;
        const botCheckPassed = input.botCheckPassed ?? claim.botCheckPassed;
        const botCheckMissing =
          input.action === 'APPROVE' && input.botCheckPassed === undefined;
        // Fail closed: only an explicit VIEWS_ONLY stamp waives the share.
        const geoRequired = claim.bonusGeoMode !== BONUS_GEO_MODE_VIEWS_ONLY;
        if (
          views === null ||
          views === undefined ||
          (geoRequired && geoHundredths === null) ||
          botCheckMissing
        ) {
          throw new BadRequestException({
            error: geoRequired
              ? 'The verified views, the target-country share and the bot check are required'
              : 'The verified views and the bot check are required',
            code: 'INVALID_INPUT',
          });
        }

        const geoVerified =
          geoHundredths !== null &&
          geoHundredths >= hundredths(contract.minGeoSharePct);
        if ((geoRequired && !geoVerified) || !botCheckPassed) {
          throw new UnprocessableEntityException({
            error: geoRequired
              ? 'The claim does not meet the geo share and bot check conditions'
              : 'The claim does not meet the bot check condition',
            code: 'BONUS_NOT_ELIGIBLE',
            geoVerified,
            botCheckPassed,
          });
        }

        const bonusCents = computeBonusCents({
          verifiedOrganicViews: views,
          rateCents: toCents(claim.ratePer1kUsd),
          capCents: toCents(claim.capUsd),
        });
        if (bonusCents <= 0) {
          throw new UnprocessableEntityException({
            error: 'The verified views earn no bonus; reject the claim instead',
            code: 'NO_BONUS_PAYABLE',
          });
        }

        const measured = {
          verifiedOrganicViews: views,
          targetGeoSharePct:
            geoHundredths === null ? null : centsToDecimalString(geoHundredths),
          geoVerified,
          botCheckPassed,
          calculatedBonusUsd: centsToDecimalString(bonusCents),
        };

        if (input.action === 'APPROVE') {
          const payoutDueAt = payoutDueAtFor(contract.bonusPayoutTerms, now);
          if (payoutDueAt === null) {
            throw new ConflictException({
              error: 'The contract has payout terms this service does not know',
              code: 'PAYOUT_TERMS_UNKNOWN',
            });
          }
          const moved = await tx.resellerViewBonusClaim.updateMany({
            where: { id: claim.id, status: { in: [...FROM_STATES.APPROVE] } },
            data: {
              ...measured,
              status: BONUS_CLAIM_STATUS.APPROVED,
              reviewedBy: input.adminId,
              reviewedAt: now,
              rejectReason: null,
              payoutDueAt,
            },
          });
          this.assertMoved(moved.count);
          await this.audit(
            tx,
            claim,
            input,
            RESELLER_AUDIT_ACTION.BONUS_CLAIM_APPROVED,
            {
              from: claim.status,
              ...measured,
              payoutDueAt: payoutDueAt.toISOString(),
              ...(input.batch ? { batch: true } : {}),
            }
          );
          return {
            claimId: claim.id,
            status: 'APPROVED',
            calculatedBonusUsd: measured.calculatedBonusUsd,
            geoVerified,
            botCheckPassed,
            payoutDueAt: payoutDueAt.toISOString(),
          };
        }

        // PAY
        if (!input.payoutMethod || !input.payoutReference || !input.paidAt) {
          throw new BadRequestException({
            error: 'The payout method, reference and date are required',
            code: 'INVALID_INPUT',
          });
        }
        await this.assertNoPayoutConflict(
          tx,
          claim.resellerId,
          input.payoutReference
        );
        const moved = await tx.resellerViewBonusClaim.updateMany({
          where: {
            id: claim.id,
            status: { in: [...FROM_STATES.PAY] },
            payoutItemId: null,
          },
          data: {
            ...measured,
            status: BONUS_CLAIM_STATUS.PAID,
            reviewedBy: claim.reviewedBy ?? input.adminId,
            reviewedAt: claim.reviewedAt ?? now,
            rejectReason: null,
            payoutMethod: input.payoutMethod,
            payoutReference: input.payoutReference,
            paidAt: input.paidAt,
            paidBy: input.adminId,
          },
        });
        this.assertMoved(moved.count);
        await this.audit(
          tx,
          claim,
          input,
          RESELLER_AUDIT_ACTION.BONUS_CLAIM_PAID,
          {
            from: claim.status,
            ...measured,
            payoutMethod: input.payoutMethod,
            payoutReference: input.payoutReference,
            paidAt: input.paidAt.toISOString(),
          }
        );
        return {
          claimId: claim.id,
          status: 'PAID',
          calculatedBonusUsd: measured.calculatedBonusUsd,
          geoVerified,
          botCheckPassed,
          payoutDueAt: claim.payoutDueAt
            ? claim.payoutDueAt.toISOString()
            : null,
        };
      }, RESELLER_TX_OPTIONS);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          error:
            'That payout reference was already used for another bonus claim',
          code: 'DUPLICATE_PAYOUT_REFERENCE',
        });
      }
      throw error;
    }
  }

  /**
   * A manual payment must not double a Wise one: not while a transfer of this reseller is bounced
   * (it may still be delivered), and not under the reference of a batched transfer (the unique
   * index no longer covers batched claims).
   */
  private async assertNoPayoutConflict(
    tx: Pick<PrismaService, 'resellerWiseTransfer' | 'resellerViewBonusClaim'>,
    resellerId: string,
    payoutReference: string
  ): Promise<void> {
    const bounced = await tx.resellerWiseTransfer.findFirst({
      where: {
        currentState: WISE_BOUNCED_STATE,
        payoutItem: { resellerId },
      },
      select: { id: true },
    });
    if (bounced) {
      throw new ConflictException({
        error:
          'A Wise transfer to this reseller bounced and is not resolved yet; wait for Wise',
        code: 'PAYOUT_BOUNCE_UNRESOLVED',
      });
    }
    const batched = await tx.resellerViewBonusClaim.findFirst({
      where: { payoutReference, payoutItemId: { not: null } },
      select: { id: true },
    });
    if (batched) {
      throw new ConflictException({
        error: 'That payout reference was already used for another bonus claim',
        code: 'DUPLICATE_PAYOUT_REFERENCE',
      });
    }
  }

  /** The stored numbers still are the ones the admin approved (an unset value cannot differ). */
  private assertUnchanged(
    claim: {
      reportedOrganicViews: number | null;
      verifiedOrganicViews: number | null;
      targetGeoSharePct: { toString(): string } | null;
      botCheckPassed: boolean;
    },
    input: DecideBonusClaimInput
  ): void {
    const views = claim.verifiedOrganicViews ?? claim.reportedOrganicViews;
    const viewsMoved = views !== null && views !== input.verifiedOrganicViews;
    const geoMoved =
      claim.targetGeoSharePct !== null &&
      input.targetGeoSharePct !== undefined &&
      hundredths(claim.targetGeoSharePct) !==
        hundredths(input.targetGeoSharePct);
    const botMoved = claim.botCheckPassed && input.botCheckPassed === false;
    if (viewsMoved || geoMoved || botMoved) {
      throw new ConflictException({
        error: 'The claim changed since it was reviewed',
        code: 'CLAIM_VALUES_CHANGED',
      });
    }
  }

  private assertMoved(count: number): void {
    if (count !== 1) {
      throw new ConflictException({
        error: 'The claim was changed by someone else',
        code: 'CLAIM_STATE_INVALID',
      });
    }
  }

  private async audit(
    tx: Pick<PrismaService, 'resellerAuditLog'>,
    claim: { id: string; resellerId: string; videoSubmissionId: string },
    input: DecideBonusClaimInput,
    action: string,
    metadata: Record<string, string | number | boolean | null>
  ): Promise<void> {
    await tx.resellerAuditLog.create({
      data: {
        resellerId: claim.resellerId,
        actorId: input.adminId,
        actorRole: 'ADMIN',
        action,
        entityType: 'ResellerViewBonusClaim',
        entityId: claim.id,
        metadata: {
          videoSubmissionId: claim.videoSubmissionId,
          ...metadata,
        },
      },
    });
  }
}
