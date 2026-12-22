/**
 * Reseller contract operations behind `/api/admin/resellers/[id]/contracts/**` (Milestone 3,
 * design 5.3.A and 5.3.D): draft, signature-gated activation (with the Complimentary Creator PRO
 * plan and its Stripe conflict guard, and the atomic renewal hand-off) and the 7-day notice.
 *
 * Every Schedule A figure is snapshotted onto the contract row from `SystemConfig`
 * (`requireResellerPricing()` fails closed with 503 when a money key is unset); a later settings
 * change never reprices a signed contract (the `reseller_contract_guard` trigger seals the row).
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

import { clearedPrepaidFields } from '@/lib/billing/prepaid';
import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type {
  ActivateContractInput,
  CreateDraftContractInput,
} from './admin-schemas';
import {
  DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
  computeScheduleASha256,
  scheduleASchemaVersionOf,
  type AgreementTemplateVersion,
  type ScheduleATerms,
} from './agreement-template';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import {
  legacyBonusTerms,
  stringList,
  type ContractBonusTerms,
} from './bonus-terms';
import {
  getResellerSettings,
  requireResellerPricing,
  type ResolvedResellerSettings,
} from './config';
import { serializeResellerContract } from './serializers';
import {
  RESELLER_PREFIXES,
  checkPdf,
  contractKey,
  deleteResellerObject,
  putResellerObject,
} from './storage';

type Tx = Prisma.TransactionClient;

export const CONVENIENCE_NOTICE_DAYS = 7;
const DAY_MS = 86_400_000;
const LIVE_STRIPE_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'];

/** What the creator's subscription row must NOT be for a complimentary plan to replace it. */
export function subscriptionConflict(
  row: {
    stripeSubscriptionId: string | null;
    status: string;
    expiresAt: Date | null;
    billingProvider: string | null;
  } | null,
  now: Date
): 'CREATOR_HAS_LIVE_STRIPE_SUB' | 'CREATOR_HAS_LIVE_PREPAID_PLAN' | null {
  if (!row) return null;
  if (
    row.stripeSubscriptionId !== null &&
    (LIVE_STRIPE_STATUSES.includes(row.status) ||
      (row.expiresAt !== null && row.expiresAt.getTime() > now.getTime()))
  ) {
    return 'CREATOR_HAS_LIVE_STRIPE_SUB';
  }
  if (
    row.billingProvider !== null &&
    row.billingProvider !== 'RESELLER_COMP' &&
    row.status === 'ACTIVE' &&
    row.expiresAt !== null &&
    row.expiresAt.getTime() > now.getTime()
  ) {
    return 'CREATOR_HAS_LIVE_PREPAID_PLAN';
  }
  return null;
}

/** The Schedule A terms of a stored contract row, ready to hash. */
export function scheduleATermsOf(row: {
  agreementTemplateVersion: string;
  agreementLanguage: string;
  startDate: Date;
  endDate: Date;
  wholesalePriceUsd: { toFixed(d: number): string };
  retailPriceUsd: { toFixed(d: number): string };
  codeDurationDays: number;
  initialBatchSize: number;
  maxUnpaidCodes: number;
  pendingCodeTtlDays: number;
  remittanceSlaHours: number;
  viewBonusRatePer1kUsd: { toFixed(d: number): string };
  viewBonusCapUsd: { toFixed(d: number): string };
  viewBonusWindowDays: number;
  minGeoSharePct: { toFixed(d: number): string };
  eligibleCountries: unknown;
  governingJurisdiction: string;
  localCourtVenue: string;
  allowedPlatforms: unknown;
  bonusGeoMode: string;
  bonusGeoPlatforms: unknown;
  viewBonusGraceDays: number | null;
  maxBonusVideosPerContract: number | null;
  bonusPayoutTerms: string;
  bonusEvidenceMode: string;
  bonusMinPayoutUsd: { toFixed(d: number): string };
}): ScheduleATerms {
  return {
    agreementTemplateVersion: row.agreementTemplateVersion,
    agreementLanguage:
      row.agreementLanguage as ScheduleATerms['agreementLanguage'],
    pricingMode: 'CONTRACT_LOCKED',
    startDate: row.startDate,
    endDate: row.endDate,
    wholesalePriceUsd: row.wholesalePriceUsd,
    retailPriceUsd: row.retailPriceUsd,
    codeDurationDays: row.codeDurationDays,
    initialBatchSize: row.initialBatchSize,
    maxUnpaidCodes: row.maxUnpaidCodes,
    pendingCodeTtlDays: row.pendingCodeTtlDays,
    remittanceSlaHours: row.remittanceSlaHours,
    viewBonusRatePer1kUsd: row.viewBonusRatePer1kUsd,
    viewBonusCapUsd: row.viewBonusCapUsd,
    viewBonusWindowDays: row.viewBonusWindowDays,
    minGeoSharePct: row.minGeoSharePct,
    eligibleCountries: Array.isArray(row.eligibleCountries)
      ? (row.eligibleCountries as string[])
      : [],
    governingJurisdiction: row.governingJurisdiction,
    localCourtVenue: row.localCourtVenue,
    // hashed from v3.3 only: the canonical form ignores them for v3.1 / v3.2
    allowedPlatforms: stringList(row.allowedPlatforms),
    bonusGeoMode: row.bonusGeoMode,
    bonusGeoPlatforms: stringList(row.bonusGeoPlatforms),
    viewBonusGraceDays: row.viewBonusGraceDays,
    maxBonusVideosPerContract: row.maxBonusVideosPerContract,
    bonusPayoutTerms: row.bonusPayoutTerms,
    bonusEvidenceMode: row.bonusEvidenceMode,
    bonusMinPayoutUsd: row.bonusMinPayoutUsd,
  };
}

/**
 * The View Bonus terms a new draft of `templateVersion` carries. A v3.1 / v3.2 draft gets exactly
 * what that wording states, whatever the settings say; a v3.3 draft copies the SystemConfig
 * figures, with the monthly payout and screen recording evidence its wording fixes.
 */
export function newContractBonusTerms(
  templateVersion: AgreementTemplateVersion,
  settings: ResolvedResellerSettings['settings']
): ContractBonusTerms {
  if (scheduleASchemaVersionOf(templateVersion) === 1) {
    return legacyBonusTerms();
  }
  // an unreadable cap must not silently become "no limit"
  if (settings.maxBonusVideosPerContract.source === 'invalid') {
    throw new AdminApiError(
      503,
      'RESELLER_SETTINGS_INVALID',
      'The maximum bonus videos setting is invalid. Save it again first.'
    );
  }
  return {
    allowedPlatforms: [...(settings.allowedPlatforms.value ?? [])].sort(),
    bonusGeoMode: settings.bonusGeoMode
      .value as ContractBonusTerms['bonusGeoMode'],
    bonusGeoPlatforms: [...(settings.bonusGeoPlatforms.value ?? [])].sort(),
    viewBonusGraceDays: settings.viewBonusGraceDays.value,
    maxBonusVideosPerContract: settings.maxBonusVideosPerContract.value,
    bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH',
    bonusEvidenceMode: 'VIDEO_RECORDING',
    bonusMinPayoutUsd: (settings.bonusMinPayoutUsd.value as number).toFixed(2),
  };
}

async function nextContractNumber(year: number): Promise<string> {
  const used = await prisma.resellerContract.count({
    where: { contractNumber: { startsWith: `DT-RSL-${year}-` } },
  });
  return `DT-RSL-${year}-${String(used + 1).padStart(4, '0')}`;
}

/** Creates a DRAFT contract with every Schedule A figure snapshotted (fails closed on pricing). */
export async function createDraftContract(
  resellerId: string,
  input: CreateDraftContractInput,
  adminId: string,
  ipAddress: string | null,
  /** Not a request field: the routes always use the default. */
  templateVersion: AgreementTemplateVersion = DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION
) {
  // 503 RESELLER_PRICING_UNSET before anything else is read or written.
  const pricing = await requireResellerPricing();
  const resolved = await getResellerSettings();
  const s = resolved.settings;

  const profile = await prisma.resellerProfile.findUnique({
    where: { id: resellerId },
    select: { id: true, status: true },
  });
  if (!profile) throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
  if (profile.status === 'TERMINATED') {
    throw new AdminApiError(
      409,
      'INVALID_STATE',
      'This reseller is terminated'
    );
  }

  if (input.renewedFromContractId) {
    const predecessor = await prisma.resellerContract.findUnique({
      where: { id: input.renewedFromContractId },
      select: { resellerId: true, status: true, endDate: true },
    });
    if (!predecessor || predecessor.resellerId !== resellerId) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Contract to renew not found');
    }
    if (predecessor.status !== 'ACTIVE') {
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'Only an active contract can be renewed'
      );
    }
    if (input.startDate.getTime() < predecessor.endDate.getTime()) {
      throw new AdminApiError(
        409,
        'RENEWAL_OVERLAP',
        'A renewal must start on or after the end of the contract it renews'
      );
    }
  }

  const countries = s.eligibleCountries.value ?? [];
  const terms = {
    codeDurationDays: s.codeDurationDays.value as number,
    initialBatchSize: s.defaultBatchSize.value as number,
    maxUnpaidCodes: s.maxUnpaidCodes.value as number,
    pendingCodeTtlDays: s.pendingCodeTtlDays.value as number,
    remittanceSlaHours: s.remittanceSlaHours.value as number,
    viewBonusWindowDays: s.viewBonusWindowDays.value as number,
    minGeoSharePct: s.minGeoSharePct.value as number,
  };

  const bonusTerms = newContractBonusTerms(templateVersion, s);

  const scheduleASha256 = computeScheduleASha256({
    agreementTemplateVersion: templateVersion,
    agreementLanguage: input.agreementLanguage,
    pricingMode: 'CONTRACT_LOCKED',
    startDate: input.startDate,
    endDate: input.endDate,
    wholesalePriceUsd: pricing.wholesalePriceUsd,
    retailPriceUsd: pricing.retailPriceUsd,
    viewBonusRatePer1kUsd: pricing.viewBonusRatePer1kUsd,
    viewBonusCapUsd: pricing.viewBonusCapUsd,
    ...terms,
    ...bonusTerms,
    eligibleCountries: countries,
    governingJurisdiction: input.governingJurisdiction,
    localCourtVenue: input.localCourtVenue,
  });

  const year = input.startDate.getUTCFullYear();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const contractNumber = await nextContractNumber(year);
    try {
      const row = await prisma.$transaction(async (tx) => {
        const created = await tx.resellerContract.create({
          data: {
            contractNumber,
            resellerId,
            startDate: input.startDate,
            endDate: input.endDate,
            status: 'DRAFT',
            pricingMode: 'CONTRACT_LOCKED',
            wholesalePriceUsd: pricing.wholesalePriceUsd,
            retailPriceUsd: pricing.retailPriceUsd,
            viewBonusRatePer1kUsd: pricing.viewBonusRatePer1kUsd,
            viewBonusCapUsd: pricing.viewBonusCapUsd,
            ...terms,
            ...bonusTerms,
            eligibleCountries: countries,
            governingJurisdiction: input.governingJurisdiction,
            localCourtVenue: input.localCourtVenue,
            agreementTemplateVersion: templateVersion,
            agreementLanguage: input.agreementLanguage,
            scheduleASha256,
            renewedFromContractId: input.renewedFromContractId ?? null,
            addendumRef: input.addendumRef ?? null,
            createdBy: adminId,
          },
        });
        await writeResellerAudit(tx, {
          resellerId,
          actorId: adminId,
          action: RESELLER_ADMIN_ACTION.CONTRACT_DRAFTED,
          entityType: 'ResellerContract',
          entityId: created.id,
          metadata: {
            contractNumber,
            renewal: input.renewedFromContractId !== undefined,
            scheduleASha256,
          },
          ipAddress,
        });
        return created;
      });
      return serializeResellerContract(row);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P2002' && attempt < 4) continue; // contract number raced: take the next one
      throw error;
    }
  }
  throw new AdminApiError(
    409,
    'DUPLICATE',
    'Could not allocate a contract number'
  );
}

/** Creates or refreshes the creator's complimentary PRO plan, inside the activation transaction. */
async function provisionComp(
  tx: Tx,
  userId: string,
  contractId: string,
  endDate: Date,
  now: Date
): Promise<void> {
  const existing = await tx.subscription.findUnique({
    where: { userId },
    select: {
      stripeSubscriptionId: true,
      status: true,
      expiresAt: true,
      billingProvider: true,
    },
  });
  const conflict = subscriptionConflict(existing, now);
  if (conflict) {
    throw new AdminApiError(
      409,
      conflict,
      conflict === 'CREATOR_HAS_LIVE_STRIPE_SUB'
        ? 'The creator has a live card subscription. Cancel it first.'
        : 'The creator has a live prepaid plan. Let it end first.'
    );
  }
  const plan = {
    ...clearedPrepaidFields(),
    billingProvider: 'RESELLER_COMP',
    prepaidReference: contractId,
    planType: 'MONTHLY',
    amountUsd: 0,
    status: 'ACTIVE' as const,
    expiresAt: endDate,
    renewalReminderSent: false,
    stripeSubscriptionId: null,
    stripePriceId: null,
    stripeCurrentPeriodEnd: null,
    stripeScheduleId: null,
    cancelAtPeriodEnd: false,
    cancelRequestedAt: null,
    cancellationReason: null,
    pendingPlanType: null,
    pendingPlanEffectiveAt: null,
  };
  await tx.subscription.upsert({
    where: { userId },
    update: plan,
    create: { userId, ...plan },
    select: { id: true },
  });
  await tx.user.update({ where: { id: userId }, data: { tier: 'PRO' } });
}

export interface ActivateOutcome {
  contract: ReturnType<typeof serializeResellerContract>;
  outcome: 'ACTIVE' | 'SCHEDULED' | 'RENEWAL_ACTIVATED';
}

/**
 * DRAFT -> ACTIVE (or SCHEDULED for a future renewal). Needs the signed PDF, the signer, the
 * template version and a Schedule A SHA-256 that matches the stored figures (the database CHECK
 * also needs `signedAt` and the document key). A renewal whose predecessor has already ended is
 * handed over in this one transaction: predecessor EXPIRED, its unpaid stock revoked, successor
 * ACTIVE and the creator's comp plan re-pointed with no revoke-then-regrant gap (L12).
 */
export async function activateContract(
  resellerId: string,
  input: ActivateContractInput,
  pdf: Uint8Array | null,
  adminId: string,
  ipAddress: string | null
): Promise<ActivateOutcome> {
  if (!pdf) {
    throw new AdminApiError(
      400,
      'SIGNED_DOCUMENT_REQUIRED',
      'Upload the signed agreement (PDF)'
    );
  }
  const check = checkPdf(pdf);
  if (!check.ok) {
    throw new AdminApiError(
      check.reason === 'TOO_LARGE' ? 413 : 400,
      check.reason === 'TOO_LARGE' ? 'FILE_TOO_LARGE' : 'NOT_A_PDF',
      check.reason === 'TOO_LARGE'
        ? 'The PDF is larger than 4 MB'
        : 'The file is not a PDF'
    );
  }

  const contract = await prisma.resellerContract.findUnique({
    where: { id: input.contractId },
  });
  if (!contract || contract.resellerId !== resellerId) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Contract not found');
  }
  if (contract.status !== 'DRAFT') {
    throw new AdminApiError(
      409,
      'INVALID_STATE',
      'Only a draft can be activated'
    );
  }
  if (input.signedAt.getTime() > Date.now() + 5 * 60_000) {
    throw new AdminApiError(
      400,
      'INVALID_INPUT',
      'signedAt cannot be in the future'
    );
  }

  // The signed document must be the figures on this row, byte for byte (H-07).
  if (input.agreementTemplateVersion !== contract.agreementTemplateVersion) {
    throw new AdminApiError(
      409,
      'TEMPLATE_VERSION_MISMATCH',
      'The agreement template version differs from the draft'
    );
  }
  const recomputed = computeScheduleASha256(scheduleATermsOf(contract));
  if (
    recomputed !== contract.scheduleASha256 ||
    input.scheduleASha256 !== contract.scheduleASha256
  ) {
    throw new AdminApiError(
      409,
      'SCHEDULE_A_MISMATCH',
      'The Schedule A hash on the signed document does not match this contract'
    );
  }

  const profile = await prisma.resellerProfile.findUnique({
    where: { id: resellerId },
    select: { id: true, userId: true, status: true },
  });
  if (!profile) throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
  if (profile.status === 'SUSPENDED' || profile.status === 'TERMINATED') {
    throw new AdminApiError(
      409,
      'INVALID_STATE',
      'This reseller cannot take a contract'
    );
  }

  const key = contractKey(contract.id, pdf);
  await putResellerObject({
    key,
    prefix: RESELLER_PREFIXES.contracts,
    body: pdf,
    contentType: check.contentType,
  });

  const now = new Date();
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const base = {
          signedAt: input.signedAt,
          signedDocumentKey: key,
          signerName: input.signerName,
          signerEmail: input.signerEmail,
        };

        // ── a renewal ────────────────────────────────────────────────
        if (contract.renewedFromContractId) {
          const predecessor = await tx.resellerContract.findUnique({
            where: { id: contract.renewedFromContractId },
          });
          if (
            !predecessor ||
            predecessor.resellerId !== resellerId ||
            predecessor.status !== 'ACTIVE'
          ) {
            throw new AdminApiError(
              409,
              'INVALID_STATE',
              'The contract being renewed is no longer active'
            );
          }
          const startsNow = contract.startDate.getTime() <= now.getTime();
          if (!startsNow || predecessor.endDate.getTime() > now.getTime()) {
            const scheduled = await tx.resellerContract.update({
              where: { id: contract.id },
              data: { ...base, status: 'SCHEDULED', activatedBy: adminId },
            });
            await writeResellerAudit(tx, {
              resellerId,
              actorId: adminId,
              action: RESELLER_ADMIN_ACTION.CONTRACT_ACTIVATED,
              entityType: 'ResellerContract',
              entityId: contract.id,
              metadata: { outcome: 'SCHEDULED', replaces: predecessor.id },
              ipAddress,
            });
            return { row: scheduled, outcome: 'SCHEDULED' as const };
          }

          // Atomic hand-off: the predecessor has ended and the renewal has started.
          await tx.resellerContract.update({
            where: { id: predecessor.id },
            data: { status: 'EXPIRED' },
          });
          await tx.resellerCode.updateMany({
            where: { contractId: predecessor.id, status: 'PENDING_PAYMENT' },
            data: {
              status: 'REVOKED',
              revokedAt: now,
              revokedBy: adminId,
              revokeReason: 'CONTRACT_EXPIRED',
            },
          });
          await tx.resellerSettlement.updateMany({
            where: {
              contractId: predecessor.id,
              status: 'PENDING_VERIFICATION',
            },
            data: {
              status: 'NEEDS_REVIEW',
              needsReviewReason: 'CONTRACT_EXPIRED',
            },
          });
          const moved = await tx.subscription.updateMany({
            where: {
              userId: profile.userId,
              billingProvider: 'RESELLER_COMP',
              prepaidReference: predecessor.id,
              status: 'ACTIVE',
            },
            data: {
              prepaidReference: contract.id,
              expiresAt: contract.endDate,
            },
          });
          if (moved.count !== 1) {
            await provisionComp(
              tx,
              profile.userId,
              contract.id,
              contract.endDate,
              now
            );
          }
          const activated = await tx.resellerContract.update({
            where: { id: contract.id },
            data: {
              ...base,
              status: 'ACTIVE',
              activatedAt: now,
              activatedBy: adminId,
              compProGrantedAt: now,
            },
          });
          await writeResellerAudit(tx, {
            resellerId,
            actorId: adminId,
            action: RESELLER_ADMIN_ACTION.CONTRACT_ACTIVATED,
            entityType: 'ResellerContract',
            entityId: contract.id,
            metadata: {
              outcome: 'RENEWAL_ACTIVATED',
              replaces: predecessor.id,
            },
            ipAddress,
          });
          return { row: activated, outcome: 'RENEWAL_ACTIVATED' as const };
        }

        // ── a first contract ─────────────────────────────────────────
        await provisionComp(
          tx,
          profile.userId,
          contract.id,
          contract.endDate,
          now
        );
        const activated = await tx.resellerContract.update({
          where: { id: contract.id },
          data: {
            ...base,
            status: 'ACTIVE',
            activatedAt: now,
            activatedBy: adminId,
            compProGrantedAt: now,
          },
        });
        if (profile.status === 'PENDING_ONBOARDING') {
          await tx.resellerProfile.update({
            where: { id: resellerId },
            data: { status: 'ACTIVE' },
          });
        }
        await writeResellerAudit(tx, {
          resellerId,
          actorId: adminId,
          action: RESELLER_ADMIN_ACTION.CONTRACT_ACTIVATED,
          entityType: 'ResellerContract',
          entityId: contract.id,
          metadata: { outcome: 'ACTIVE' },
          ipAddress,
        });
        return { row: activated, outcome: 'ACTIVE' as const };
      },
      { maxWait: 5_000, timeout: 20_000 }
    );
    return {
      contract: serializeResellerContract(result.row),
      outcome: result.outcome,
    };
  } catch (error) {
    // The signed PDF was stored before the transaction; a refused activation must not leave it.
    await deleteResellerObject({
      key,
      prefix: RESELLER_PREFIXES.contracts,
    }).catch(() => undefined);
    const code = (error as { code?: string }).code;
    if (code === 'P2002') {
      throw new AdminApiError(
        409,
        'CONTRACT_ALREADY_ACTIVE',
        'This reseller already has an active or scheduled contract'
      );
    }
    throw error;
  }
}

/** Clause 9.3: serves the 7-day convenience notice. The contract stays ACTIVE until it runs out. */
export async function serveTerminationNotice(
  resellerId: string,
  contractId: string,
  terminatingParty: 'COMPANY' | 'RESELLER',
  adminId: string,
  ipAddress: string | null
) {
  return prisma.$transaction(async (tx) => {
    const contract = await tx.resellerContract.findUnique({
      where: { id: contractId },
      select: {
        id: true,
        resellerId: true,
        status: true,
        terminationNoticeAt: true,
      },
    });
    // A contract of another reseller is "not found", never "forbidden" (no id probing).
    if (!contract || contract.resellerId !== resellerId) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Contract not found');
    }
    if (contract.status !== 'ACTIVE') {
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'Only an active contract can be noticed'
      );
    }
    if (contract.terminationNoticeAt !== null) {
      throw new AdminApiError(
        409,
        'NOTICE_ALREADY_SERVED',
        'A notice was already served'
      );
    }
    const now = new Date();
    const effective = new Date(
      now.getTime() + CONVENIENCE_NOTICE_DAYS * DAY_MS
    );
    const moved = await tx.resellerContract.updateMany({
      where: { id: contractId, status: 'ACTIVE', terminationNoticeAt: null },
      data: {
        terminationNoticeAt: now,
        terminationEffectiveAt: effective,
        terminatingParty,
      },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'NOTICE_ALREADY_SERVED',
        'A notice was already served'
      );
    }
    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.CONTRACT_NOTICE_SERVED,
      entityType: 'ResellerContract',
      entityId: contractId,
      metadata: { terminatingParty, effectiveAt: effective.toISOString() },
      ipAddress,
    });
    const row = await tx.resellerContract.findUniqueOrThrow({
      where: { id: contractId },
    });
    return serializeResellerContract(row);
  });
}
