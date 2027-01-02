/**
 * Free sample reporting (M5, blueprint §11 and §13): the admin's funnel numbers by batch, holder
 * and campaign, what a reseller may see of their own codes, and marking one handed out.
 *
 * Conversion reads the same paid events as `lib/admin/analytics/users.ts` (a card invoice above
 * zero, a completed transfer or dLocal payment) plus a redeemed PRO pass, and leaves out staff and
 * tester accounts as that funnel does. Nothing here returns who redeemed a code.
 *
 * @module lib/sample-code/reporting
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { AdminApiError } from '@/lib/reseller/admin-api';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';

import { redactCodes } from './code-generator';
import { deriveStatus } from './serializers';
import type { SampleCodeHolderType, SampleCodeStatus } from './types';

const DAY_MS = 86_400_000;
/** As many codes as the portal lists of anything else. */
const RESELLER_LIST_LIMIT = 300;

export interface ConversionWindows {
  d7: number;
  d14: number;
  d30: number;
}

export interface SampleFunnelMetrics {
  issued: number;
  available: number;
  handedOut: number;
  redeemed: number;
  expired: number;
  revoked: number;
  /** Redeemed out of issued, in percent. */
  redemptionRatePct: number;
  /** Redeemers who paid within N days of redeeming (cumulative: d30 includes d7). */
  converted: ConversionWindows;
  /** Redeemed codes that a reseller held: the base of the figure below. */
  resellerRedeemed: number;
  /** Redeemers who redeemed a PRO pass of the same reseller; null when no code was a reseller's. */
  convertedSameReseller: ConversionWindows | null;
}

export interface SampleBatchFunnel extends SampleFunnelMetrics {
  batchId: string;
  batchNumber: string;
  holderType: SampleCodeHolderType;
  holderLabel: string;
  campaign: string | null;
  createdAt: string;
}

export interface SampleHolderFunnel extends SampleFunnelMetrics {
  holderType: SampleCodeHolderType;
  holderResellerId: string | null;
  holderLabel: string;
}

export interface SampleCampaignFunnel extends SampleFunnelMetrics {
  campaign: string | null;
}

export interface SampleFunnelSummaryDto {
  totals: SampleFunnelMetrics;
  byBatch: SampleBatchFunnel[];
  byHolder: SampleHolderFunnel[];
  byCampaign: SampleCampaignFunnel[];
}

export interface ResellerSampleDto {
  id: string;
  sequenceLabel: string;
  code: string;
  status: SampleCodeStatus;
  expiresAt: string;
  handedOutAt: string | null;
  handedOutNote: string | null;
  redeemedAt: string | null;
}

export interface ResellerSampleListDto {
  samples: ResellerSampleDto[];
  counts: {
    issued: number;
    available: number;
    redeemed: number;
    /** A total only, never per code, so a reseller cannot tell which recipient later paid. */
    convertedWithYou: number;
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONVERSION
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface PassRedemption {
  at: number;
  resellerId: string;
}

interface Conversions {
  /** Times a user paid, by any route. */
  paid: Map<string, number[]>;
  /** The PRO passes a user redeemed, with the reseller of each. */
  passes: Map<string, PassRedemption[]>;
}

function add<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Staff and accounts marked staff or tester: never a conversion. */
async function loadLeftOut(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const who = { in: userIds };
  const [staff, marked] = await Promise.all([
    prisma.user.findMany({
      where: { id: who, role: { not: 'USER' } },
      select: { id: true },
    }),
    prisma.trialGrant.findMany({
      where: { userId: who, excluded: { in: ['staff', 'tester'] } },
      select: { userId: true },
    }),
  ]);
  return new Set([
    ...staff.map((user) => user.id),
    ...marked.map((grant) => grant.userId),
  ]);
}

async function loadPasses(
  userIds: string[],
  leftOut: Set<string>
): Promise<Map<string, PassRedemption[]>> {
  const passes = new Map<string, PassRedemption[]>();
  if (userIds.length === 0) return passes;
  const codes = await prisma.resellerCode.findMany({
    where: { redeemedByUserId: { in: userIds }, status: 'REDEEMED' },
    select: { redeemedByUserId: true, redeemedAt: true, resellerId: true },
  });
  for (const code of codes) {
    const userId = code.redeemedByUserId;
    if (!userId || !code.redeemedAt || leftOut.has(userId)) continue;
    const at = code.redeemedAt.getTime();
    add(passes, userId, { at, resellerId: code.resellerId });
  }
  return passes;
}

async function loadConversions(userIds: string[]): Promise<Conversions> {
  const paid = new Map<string, number[]>();
  if (userIds.length === 0) return { paid, passes: new Map() };

  const who = { in: userIds };
  const leftOut = await loadLeftOut(userIds);
  const [invoices, payments, passes] = await Promise.all([
    prisma.invoice.findMany({
      where: { userId: who, paidAt: { not: null }, amountTotal: { gt: 0 } },
      select: { userId: true, paidAt: true },
    }),
    prisma.payment.findMany({
      where: {
        userId: who,
        provider: { in: ['DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT'] },
        status: 'COMPLETED',
        amountUSD: { gt: 0 },
      },
      select: { userId: true, paidAt: true, createdAt: true },
    }),
    loadPasses(userIds, leftOut),
  ]);

  const count = (userId: string, at: number): void => {
    if (!leftOut.has(userId)) add(paid, userId, at);
  };
  for (const invoice of invoices) {
    if (invoice.paidAt) count(invoice.userId, invoice.paidAt.getTime());
  }
  for (const payment of payments) {
    count(payment.userId, (payment.paidAt ?? payment.createdAt).getTime());
  }
  for (const [userId, list] of passes) {
    for (const pass of list) count(userId, pass.at);
  }
  return { paid, passes };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ADMIN SUMMARY
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface CountedCode {
  holderResellerId: string | null;
  status: string;
  expiresAt: Date;
  handedOutAt: Date | null;
  redeemedByUserId: string | null;
  redeemedAt: Date | null;
}

const noWindows = (): ConversionWindows => ({ d7: 0, d14: 0, d30: 0 });

/** Adds one redeemer to every window that reaches their first qualifying event. */
function countWithin(
  windows: ConversionWindows,
  redeemedAt: number,
  events: number[]
): void {
  const later = events.filter((at) => at >= redeemedAt);
  if (later.length === 0) return;
  const after = Math.min(...later) - redeemedAt;
  if (after <= 7 * DAY_MS) windows.d7 += 1;
  if (after <= 14 * DAY_MS) windows.d14 += 1;
  if (after <= 30 * DAY_MS) windows.d30 += 1;
}

function measure(
  codes: CountedCode[],
  conversions: Conversions,
  now: Date
): SampleFunnelMetrics {
  const counts = { available: 0, redeemed: 0, expired: 0, revoked: 0 };
  let handedOut = 0;
  let resellerCodes = 0;
  let resellerRedeemed = 0;
  const converted = noWindows();
  const sameReseller = noWindows();

  for (const code of codes) {
    const status = deriveStatus(code, now);
    if (status === 'ACTIVE') counts.available += 1;
    else if (status === 'REDEEMED') counts.redeemed += 1;
    else if (status === 'EXPIRED') counts.expired += 1;
    else counts.revoked += 1;
    if (code.handedOutAt) handedOut += 1;

    const resellerId = code.holderResellerId;
    if (resellerId) resellerCodes += 1;
    if (status !== 'REDEEMED') continue;
    if (resellerId) resellerRedeemed += 1;

    const userId = code.redeemedByUserId;
    if (!userId || !code.redeemedAt) continue;
    const from = code.redeemedAt.getTime();
    countWithin(converted, from, conversions.paid.get(userId) ?? []);
    if (!resellerId) continue;
    countWithin(
      sameReseller,
      from,
      (conversions.passes.get(userId) ?? [])
        .filter((pass) => pass.resellerId === resellerId)
        .map((pass) => pass.at)
    );
  }

  return {
    issued: codes.length,
    ...counts,
    handedOut,
    redemptionRatePct:
      codes.length > 0
        ? Math.round((counts.redeemed / codes.length) * 10_000) / 100
        : 0,
    converted,
    resellerRedeemed,
    convertedSameReseller: resellerCodes > 0 ? sameReseller : null,
  };
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) add(groups, keyOf(row), row);
  return groups;
}

/** Reseller holders by partner handle, admins by name: never by e-mail address. */
async function holderLabels(
  batches: Array<{ holderResellerId: string | null; holderUserId: string }>
): Promise<
  (batch: { holderResellerId: string | null; holderUserId: string }) => string
> {
  const resellerIds = batches.flatMap((b) =>
    b.holderResellerId ? [b.holderResellerId] : []
  );
  const adminIds = batches.flatMap((b) =>
    b.holderResellerId ? [] : [b.holderUserId]
  );
  const [resellers, admins] = await Promise.all([
    prisma.resellerProfile.findMany({
      where: { id: { in: resellerIds } },
      select: { id: true, partnerHandle: true },
    }),
    prisma.user.findMany({
      where: { id: { in: adminIds } },
      select: { id: true, name: true },
    }),
  ]);
  const handles = new Map(resellers.map((r) => [r.id, r.partnerHandle]));
  const names = new Map(admins.map((u) => [u.id, u.name]));
  return (batch) =>
    batch.holderResellerId
      ? (handles.get(batch.holderResellerId) ?? batch.holderResellerId)
      : names.get(batch.holderUserId) ||
        `Admin ${batch.holderUserId.slice(-6)}`;
}

export async function getSampleFunnelSummary(
  now: Date = new Date()
): Promise<SampleFunnelSummaryDto> {
  // neither the codes themselves nor the redeemer hashes are read
  const [codes, batches] = await Promise.all([
    prisma.sampleCode.findMany({
      select: {
        batchId: true,
        holderResellerId: true,
        status: true,
        expiresAt: true,
        handedOutAt: true,
        redeemedByUserId: true,
        redeemedAt: true,
      },
    }),
    prisma.sampleCodeBatch.findMany({
      select: {
        id: true,
        batchNumber: true,
        holderType: true,
        holderUserId: true,
        holderResellerId: true,
        campaign: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
  ]);
  const redeemers = [
    ...new Set(
      codes.flatMap((c) => (c.redeemedByUserId ? [c.redeemedByUserId] : []))
    ),
  ];
  const [conversions, labelOf] = await Promise.all([
    loadConversions(redeemers),
    holderLabels(batches),
  ]);

  const codesOf = groupBy(codes, (code) => code.batchId);
  const rowsOf = (group: typeof batches): typeof codes =>
    group.flatMap((batch) => codesOf.get(batch.id) ?? []);
  const metricsOf = (group: typeof batches): SampleFunnelMetrics =>
    measure(rowsOf(group), conversions, now);
  // a campaign name is free text: a code pasted into it must not travel on
  const campaignOf = (campaign: string | null): string | null =>
    campaign ? redactCodes(campaign) : null;

  return {
    totals: measure(codes, conversions, now),
    byBatch: batches.map((batch) => ({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      holderType: batch.holderType as SampleCodeHolderType,
      holderLabel: labelOf(batch),
      campaign: campaignOf(batch.campaign),
      createdAt: batch.createdAt.toISOString(),
      ...metricsOf([batch]),
    })),
    byHolder: [
      ...groupBy(
        batches,
        (b) => b.holderResellerId ?? `admin:${b.holderUserId}`
      ).values(),
    ]
      .map((group) => ({
        holderType: group[0]!.holderType as SampleCodeHolderType,
        holderResellerId: group[0]!.holderResellerId,
        holderLabel: labelOf(group[0]!),
        ...metricsOf(group),
      }))
      .sort((a, b) => b.issued - a.issued),
    byCampaign: [...groupBy(batches, (b) => b.campaign ?? '').values()]
      .map((group) => ({
        campaign: campaignOf(group[0]!.campaign),
        ...metricsOf(group),
      }))
      .sort((a, b) => b.issued - a.issued),
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RESELLER PORTAL
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface OwnCode {
  id: string;
  sequenceLabel: string;
  code: string;
  status: string;
  expiresAt: Date;
  handedOutAt: Date | null;
  handedOutNote: string | null;
  redeemedAt: Date | null;
}

/** Field by field, so nothing else on a row can travel by being spread. */
function toResellerSample(row: OwnCode, now: Date): ResellerSampleDto {
  return {
    id: row.id,
    sequenceLabel: row.sequenceLabel,
    code: row.code,
    status: deriveStatus(row, now),
    expiresAt: row.expiresAt.toISOString(),
    handedOutAt: row.handedOutAt?.toISOString() ?? null,
    handedOutNote: row.handedOutNote ?? null,
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
  };
}

/** The codes of one reseller. `resellerId` comes from the session guard, never from a request. */
export async function listResellerSamples(
  resellerId: string,
  now: Date = new Date()
): Promise<ResellerSampleListDto> {
  const rows = await prisma.sampleCode.findMany({
    where: { holderType: 'RESELLER', holderResellerId: resellerId },
    select: {
      id: true,
      sequenceLabel: true,
      code: true,
      status: true,
      expiresAt: true,
      handedOutAt: true,
      handedOutNote: true,
      redeemedByUserId: true,
      redeemedAt: true,
    },
    orderBy: [{ createdAt: 'desc' }, { sequenceLabel: 'asc' }],
  });
  const redeemers = rows.flatMap((row) =>
    row.redeemedByUserId ? [row.redeemedByUserId] : []
  );
  const passes = await loadPasses(redeemers, await loadLeftOut(redeemers));
  const withYou = rows.filter(
    (row) =>
      row.redeemedByUserId &&
      row.redeemedAt &&
      (passes.get(row.redeemedByUserId) ?? []).some(
        (pass) =>
          pass.resellerId === resellerId && pass.at >= row.redeemedAt!.getTime()
      )
  ).length;

  const samples = rows.map((row) => toResellerSample(row, now));
  // the codes still to give away first; the sort is stable, so newest first within each
  samples.sort(
    (a, b) => Number(b.status === 'ACTIVE') - Number(a.status === 'ACTIVE')
  );

  return {
    samples: samples.slice(0, RESELLER_LIST_LIMIT),
    counts: {
      issued: samples.length,
      available: samples.filter((s) => s.status === 'ACTIVE').length,
      redeemed: samples.filter((s) => s.status === 'REDEEMED').length,
      convertedWithYou: withYou,
    },
  };
}

/** Marks a code this reseller holds as given to someone. Anyone else's answers 404. */
export async function markResellerSampleHandedOut(input: {
  codeId: string;
  note: string | undefined;
  resellerId: string;
  actorId: string;
  ipAddress: string | null;
}): Promise<ResellerSampleDto> {
  const { codeId, note, resellerId, actorId, ipAddress } = input;
  return prisma.$transaction(async (tx) => {
    const code = await tx.sampleCode.findUnique({ where: { id: codeId } });
    if (
      !code ||
      code.holderType !== 'RESELLER' ||
      code.holderResellerId !== resellerId
    ) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Code not found');
    }
    if (code.status === 'REVOKED') {
      throw new AdminApiError(409, 'CODE_REVOKED', 'That code was revoked');
    }
    const now = new Date();
    const updated = await tx.sampleCode.update({
      where: { id: codeId },
      data: {
        handedOutAt: code.handedOutAt ?? now,
        ...(note === undefined ? {} : { handedOutNote: note || null }),
      },
    });
    await writeResellerAudit(tx, {
      resellerId,
      actorId,
      actorRole: 'RESELLER',
      action: RESELLER_ADMIN_ACTION.SAMPLE_CODE_HANDED_OUT,
      entityType: 'SampleCode',
      entityId: code.id,
      metadata: { label: code.sequenceLabel },
      ipAddress,
    });
    return toResellerSample(updated, now);
  });
}
