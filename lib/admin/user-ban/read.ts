/**
 * The reads behind the User Ban console (design §11, order UB-3 section 5.2).
 *
 * Read only. Every change of a case goes through operation-service (order UB3-2), including
 * "seen". Callers check `requireAdmin()` / `requireAdminPage()` first.
 *
 * Stored text (summaries, notes, names) is hostile by construction: control and bidirectional
 * characters are removed here as well as on the way in, and the console renders it as text.
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';
import { resolveUbConfig } from '@trading-alerts/types/user-ban';

import { BAN_KEY_PREFIX, isAccountBarred } from '@/lib/auth/user-active';
import { prisma } from '@/lib/db/prisma';
import { getRedisClient } from '@/lib/redis/client';
import { providerOf } from '@/lib/stripe/subscription-actions';

import {
  BAN_PAGE_SIZE,
  BAN_SEARCH_LIMIT,
  type BanAccountType,
  type BanActor,
  type BanBlock,
  type BanCandidate,
  type BanCaseDetail,
  type BanCaseList,
  type BanCaseRow,
  type BanGate,
  type BanListQuery,
  type BanSummary,
  type BanTab,
} from './types';

/** The longest a case page waits for Redis before it says the gate is unknown. */
const GATE_TIMEOUT_MS = 1_000;
const EVIDENCE_LIMIT = 100;
const AUDIT_LIMIT = 200;

const OPEN_STATUSES = ['OPEN', 'APPEALED'] as const;

const TAB_STATUSES: Record<BanTab, Prisma.UserBanCaseWhereInput> = {
  review: { status: { in: ['OPEN'] } },
  // Also narrowed to the cases with a waiting appeal: a kept one stays `APPEALED`.
  appeals: { status: { in: ['APPEALED'] } },
  active: { status: { in: [...OPEN_STATUSES] } },
  terminated: { status: { in: ['TERMINATED'] } },
};

/** C0 and C1 controls but tab and line feed, then the bidirectional marks and isolates. */
const UNSAFE_CHARACTERS =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

function clean(value: string): string {
  return value.replace(UNSAFE_CHARACTERS, '');
}

const cleanOrNull = (value: string | null | undefined): string | null =>
  value === null || value === undefined ? null : clean(value);

const iso = (value: Date | null | undefined): string | null =>
  value ? value.toISOString() : null;

/** `a***@example.com`: enough to recognise an account, not to copy its address. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '(no e-mail)';
  const [name = '', domain = ''] = email.split('@');
  return clean(`${name.slice(0, 1)}***@${domain}`);
}

export async function getBanSummary(): Promise<BanSummary> {
  const [unseen, active, terminated, appealsPending] = await Promise.all([
    // Open cases only: the badge adds the waiting appeals, so no case counts twice.
    prisma.userBanCase.count({
      where: { ...TAB_STATUSES.review, adminSeenAt: null },
    }),
    prisma.userBanCase.count({ where: TAB_STATUSES.active }),
    prisma.userBanCase.count({ where: TAB_STATUSES.terminated }),
    prisma.userBanAppeal.count({ where: { status: 'PENDING' } }),
  ]);
  return { unseen, active, terminated, appealsPending };
}

/** Of these accounts, the ones of one type. */
async function accountsOfType(
  ids: string[],
  type: BanAccountType
): Promise<string[]> {
  if (type === 'AFFILIATE') {
    const rows = await prisma.affiliateProfile.findMany({
      where: { userId: { in: ids } },
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }
  if (type === 'RESELLER') {
    const rows = await prisma.resellerProfile.findMany({
      where: { userId: { in: ids } },
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }
  const rows = await prisma.user.findMany({
    where: { id: { in: ids }, tier: type },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** A case has no relation to its user, so search and type narrow by id first. */
async function listWhere(
  query: BanListQuery
): Promise<Prisma.UserBanCaseWhereInput> {
  const base = TAB_STATUSES[query.tab];
  if (!query.q && !query.type) return base;

  const inTab = await prisma.userBanCase.findMany({
    where: base,
    select: { userId: true },
    distinct: ['userId'],
  });
  let ids = inTab.map((row) => row.userId);
  if (query.type) ids = await accountsOfType(ids, query.type);
  if (!query.q) return { ...base, userId: { in: ids } };

  const contains = { contains: query.q, mode: 'insensitive' as const };
  const matched = await prisma.user.findMany({
    where: { id: { in: ids }, OR: [{ email: contains }, { name: contains }] },
    select: { id: true },
  });
  return {
    ...base,
    // The reference matches on its own, but the type filter still holds.
    ...(query.type ? { userId: { in: ids } } : {}),
    OR: [{ ref: contains }, { userId: { in: matched.map((row) => row.id) } }],
  };
}

const ROW_SELECT = {
  id: true,
  ref: true,
  userId: true,
  status: true,
  summary: true,
  riskScore: true,
  bannedAt: true,
  adminSeenAt: true,
  undoUntil: true,
  terminationRequestedBy: true,
} satisfies Prisma.UserBanCaseSelect;

type CaseRecord = Prisma.UserBanCaseGetPayload<{ select: typeof ROW_SELECT }>;

/** The table's rows, each with its user's masked address and account types. */
async function toRows(rows: CaseRecord[]): Promise<BanCaseRow[]> {
  const ids = [...new Set(rows.map((row) => row.userId))];
  const [users, affiliates, resellers] = ids.length
    ? await Promise.all([
        prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, email: true, tier: true },
        }),
        prisma.affiliateProfile.findMany({
          where: { userId: { in: ids } },
          select: { userId: true },
        }),
        prisma.resellerProfile.findMany({
          where: { userId: { in: ids } },
          select: { userId: true },
        }),
      ])
    : [[], [], []];
  const userById = new Map(users.map((user) => [user.id, user]));
  const isAffiliate = new Set(affiliates.map((row) => row.userId));
  const isReseller = new Set(resellers.map((row) => row.userId));

  return rows.map((row) => {
    const user = userById.get(row.userId);
    const types: BanAccountType[] = user ? [user.tier] : [];
    if (isAffiliate.has(row.userId)) types.push('AFFILIATE');
    if (isReseller.has(row.userId)) types.push('RESELLER');
    return {
      ref: row.ref,
      status: row.status,
      maskedEmail: maskEmail(user?.email),
      types,
      bannedAt: row.bannedAt.toISOString(),
      summary: clean(row.summary),
      score: row.riskScore,
      seen: row.adminSeenAt !== null,
      terminationRequested: row.terminationRequestedBy !== null,
      undoUntil: iso(row.undoUntil),
    };
  });
}

const pageOf = (
  query: BanListQuery,
  total: number,
  cases: BanCaseRow[]
): BanCaseList => ({
  cases,
  total,
  page: query.page,
  pageSize: BAN_PAGE_SIZE,
  totalPages: Math.max(1, Math.ceil(total / BAN_PAGE_SIZE)),
});

/** The review target of an appeal; read here only to mark the ones that waited too long. */
const APPEAL_TARGET = 'user_ban.sla.appeal_hours';

/**
 * The Appeals tab: the cases with a waiting appeal, the longest wait first (order UB4-6). An appeal
 * has no relation to its case, so the order comes from the appeals and is applied here.
 */
async function listAppealCases(query: BanListQuery): Promise<BanCaseList> {
  const [appeals, target] = await Promise.all([
    prisma.userBanAppeal.findMany({
      where: { status: 'PENDING' },
      orderBy: { submittedAt: 'asc' },
      select: { caseId: true, submittedAt: true },
    }),
    prisma.systemConfig.findUnique({
      where: { key: APPEAL_TARGET },
      select: { value: true },
    }),
  ]);
  const found = await prisma.userBanCase.findMany({
    where: {
      ...(await listWhere(query)),
      id: { in: appeals.map((appeal) => appeal.caseId) },
    },
    select: ROW_SELECT,
  });

  const byId = new Map(found.map((row) => [row.id, row]));
  const waiting = appeals.flatMap((appeal) => {
    const row = byId.get(appeal.caseId);
    return row ? [{ row, submittedAt: appeal.submittedAt }] : [];
  });
  const start = (query.page - 1) * BAN_PAGE_SIZE;
  const shown = waiting.slice(start, start + BAN_PAGE_SIZE);
  const rows = await toRows(shown.map((entry) => entry.row));

  return {
    ...pageOf(
      query,
      waiting.length,
      rows.map((row, index) => ({
        ...row,
        appealSubmittedAt: shown[index]!.submittedAt.toISOString(),
      }))
    ),
    appealTargetHours: Number(
      resolveUbConfig(APPEAL_TARGET, target?.value).value
    ),
  };
}

export async function listBanCases(query: BanListQuery): Promise<BanCaseList> {
  if (query.tab === 'appeals') return listAppealCases(query);

  const where = await listWhere(query);
  const [total, rows] = await Promise.all([
    prisma.userBanCase.count({ where }),
    prisma.userBanCase.findMany({
      where,
      orderBy: { bannedAt: 'desc' },
      skip: (query.page - 1) * BAN_PAGE_SIZE,
      take: BAN_PAGE_SIZE,
      select: ROW_SELECT,
    }),
  ]);
  return pageOf(query, total, await toRows(rows));
}

/**
 * Accounts for the manual-ban dialog, by name or e-mail. The ones operation-service would refuse,
 * or that are already barred, say why. The e-mail is not masked: the admin has to be sure which
 * account is banned.
 */
export async function searchBanCandidates(q: string): Promise<BanCandidate[]> {
  const contains = { contains: q, mode: 'insensitive' as const };
  const users = await prisma.user.findMany({
    where: { OR: [{ email: contains }, { name: contains }] },
    orderBy: { createdAt: 'desc' },
    take: BAN_SEARCH_LIMIT,
    select: {
      id: true,
      email: true,
      name: true,
      tier: true,
      role: true,
      accountStatus: true,
    },
  });
  if (users.length === 0) return [];

  const blocked = (user: (typeof users)[number]): BanBlock => {
    if (user.role === 'ADMIN') return 'ADMIN';
    return user.accountStatus === 'ACTIVE' ? null : user.accountStatus;
  };

  return users.map((user) => ({
    id: user.id,
    email: clean(user.email),
    name: cleanOrNull(user.name),
    tier: user.tier,
    blocked: blocked(user),
  }));
}

/** Redis must hold `ub:ban:{userId}` exactly when the account is barred (order UB3-4). */
async function readGate(
  userId: string,
  shouldBeClosed: boolean
): Promise<BanGate> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const found = await Promise.race([
      getRedisClient().exists(`${BAN_KEY_PREFIX}${userId}`),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('redis gave no answer in time')),
          GATE_TIMEOUT_MS
        );
      }),
    ]);
    const closed = found > 0;
    return {
      state: closed === shouldBeClosed ? 'match' : 'mismatch',
      shouldBeClosed,
    };
  } catch (error) {
    console.error('[user-ban] gate state unreadable:', error);
    return { state: 'unknown', shouldBeClosed };
  } finally {
    clearTimeout(timer);
  }
}

/** One `key: value` line per entry of an audit row's detail. */
function detailLines(detail: unknown): string[] {
  if (detail === null || typeof detail !== 'object') return [];
  return Object.entries(detail)
    .filter(([, value]) => value !== null)
    .map(([key, value]) =>
      clean(
        `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`
      )
    );
}

async function readActors(
  ids: (string | null)[]
): Promise<Map<string, BanActor>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map();
  const rows = await prisma.user.findMany({
    where: { id: { in: wanted } },
    select: { id: true, name: true, email: true },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, name: cleanOrNull(row.name), email: row.email },
    ])
  );
}

/** Switches the automatic stop and cancel; read here only to word the terminate dialog. */
const BILLING_ON_TERMINATE = 'user_ban.money.billing_on_terminate';

/** The billing record operation-service keeps on the case (order UB-3e). */
function billingView(priorStatuses: unknown): BanCaseDetail['billing'] {
  const billing = (priorStatuses as { billing?: unknown } | null)?.billing as
    | {
        pauseWanted?: boolean;
        status: NonNullable<BanCaseDetail['billing']>['status'];
        note: string | null;
        failures: number;
      }
    | undefined;
  if (!billing) return null;
  return {
    paused: billing.pauseWanted === true,
    status: billing.status,
    note: billing.note,
    failing: billing.failures > 0,
  };
}

function terminateBilling(
  subscription: {
    status: string;
    stripeSubscriptionId: string | null;
    stripeScheduleId: string | null;
  } | null,
  setting: string | undefined
): BanCaseDetail['terminateBilling'] {
  if (!subscription?.stripeSubscriptionId) return 'none';
  if (subscription.status === 'CANCELED') return 'none';
  const { value } = resolveUbConfig(BILLING_ON_TERMINATE, setting);
  return value === 'cancel_after_undo_window' && !subscription.stripeScheduleId
    ? 'automatic'
    : 'by_hand';
}

export async function getBanCaseDetail(
  ref: string
): Promise<BanCaseDetail | null> {
  const banCase = await prisma.userBanCase.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      userId: true,
      status: true,
      trigger: true,
      mode: true,
      ruleIds: true,
      riskScore: true,
      summary: true,
      atoHint: true,
      bannedAt: true,
      bannedBy: true,
      adminSeenAt: true,
      probationUntil: true,
      resolvedAt: true,
      resolvedBy: true,
      resolution: true,
      resolutionNote: true,
      undoUntil: true,
      terminationRequestedBy: true,
      terminationRequestedAt: true,
      version: true,
      priorStatuses: true,
    },
  });
  if (!banCase) return null;
  const { userId } = banCase;

  const [
    user,
    subscription,
    affiliate,
    reseller,
    deletionRequest,
    evidence,
    audit,
    billingSwitch,
    appeal,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        tier: true,
        role: true,
        accountStatus: true,
        isActive: true,
        createdAt: true,
      },
    }),
    prisma.subscription.findUnique({
      where: { userId },
      select: {
        status: true,
        planType: true,
        stripeSubscriptionId: true,
        dLocalPaymentId: true,
        billingProvider: true,
        stripeCurrentPeriodEnd: true,
        expiresAt: true,
        cancelAtPeriodEnd: true,
        stripeScheduleId: true,
      },
    }),
    prisma.affiliateProfile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    }),
    prisma.resellerProfile.findUnique({
      where: { userId },
      select: { id: true, status: true, partnerHandle: true },
    }),
    prisma.accountDeletionRequest.findFirst({
      where: { userId, status: { in: ['PENDING', 'CONFIRMED'] } },
      orderBy: { createdAt: 'desc' },
      // Never the token: it cancels or confirms the request.
      select: {
        status: true,
        createdAt: true,
        confirmedAt: true,
        expiresAt: true,
      },
    }),
    prisma.securitySignal.findMany({
      where: { caseId: banCase.id },
      orderBy: { createdAt: 'asc' },
      take: EVIDENCE_LIMIT,
      select: {
        id: true,
        createdAt: true,
        ruleId: true,
        severity: true,
        points: true,
        method: true,
        route: true,
        status: true,
      },
    }),
    prisma.userBanAuditLog.findMany({
      where: { caseId: banCase.id },
      orderBy: { createdAt: 'asc' },
      take: AUDIT_LIMIT,
      select: {
        id: true,
        createdAt: true,
        actorType: true,
        actorId: true,
        action: true,
        detail: true,
      },
    }),
    prisma.systemConfig.findUnique({
      where: { key: BILLING_ON_TERMINATE },
      select: { value: true },
    }),
    prisma.userBanAppeal.findUnique({
      where: { caseId: banCase.id },
      select: {
        status: true,
        message: true,
        addendum: true,
        locale: true,
        submittedAt: true,
        reviewedAt: true,
        reviewedBy: true,
      },
    }),
  ]);

  const [commissions, actors, gate] = await Promise.all([
    affiliate
      ? prisma.commission.groupBy({
          by: ['status'],
          where: {
            affiliateProfileId: affiliate.id,
            status: { in: ['PENDING', 'APPROVED'] },
          },
          _sum: { commissionAmount: true },
        })
      : [],
    readActors([
      banCase.bannedBy,
      banCase.resolvedBy,
      banCase.terminationRequestedBy,
      appeal?.reviewedBy ?? null,
      ...audit.map((row) => (row.actorType === 'ADMIN' ? row.actorId : null)),
    ]),
    readGate(userId, user !== null && isAccountBarred(user)),
  ]);

  const commissionSum = (status: 'PENDING' | 'APPROVED'): number =>
    Number(
      commissions.find((row) => row.status === status)?._sum.commissionAmount ??
        0
    );
  // An account that is gone keeps its id in the trail.
  const actor = (id: string | null): BanActor | null =>
    id === null ? null : (actors.get(id) ?? { id, name: null, email: null });

  return {
    case: {
      ref: banCase.ref,
      status: banCase.status,
      trigger: banCase.trigger,
      mode: banCase.mode,
      ruleIds: banCase.ruleIds,
      score: banCase.riskScore,
      summary: clean(banCase.summary),
      accountTakeoverHint: banCase.atoHint,
      bannedAt: banCase.bannedAt.toISOString(),
      bannedBy: actor(banCase.bannedBy),
      seenAt: iso(banCase.adminSeenAt),
      resolution: banCase.resolution,
      resolvedAt: iso(banCase.resolvedAt),
      resolvedBy: actor(banCase.resolvedBy),
      resolutionNote: cleanOrNull(banCase.resolutionNote),
      undoUntil: iso(banCase.undoUntil),
      probationUntil: iso(banCase.probationUntil),
      terminationRequestedBy: actor(banCase.terminationRequestedBy),
      terminationRequestedAt: iso(banCase.terminationRequestedAt),
      version: banCase.version,
    },
    user: user && {
      id: user.id,
      name: cleanOrNull(user.name),
      email: user.email,
      tier: user.tier,
      role: user.role,
      accountStatus: user.accountStatus,
      isActive: user.isActive,
      createdAt: user.createdAt.toISOString(),
    },
    billing: billingView(banCase.priorStatuses),
    terminateBilling: terminateBilling(subscription, billingSwitch?.value),
    subscription: subscription && {
      status: subscription.status,
      planType: subscription.planType,
      provider: providerOf(subscription),
      renewsAt: iso(
        subscription.stripeSubscriptionId
          ? subscription.stripeCurrentPeriodEnd
          : subscription.expiresAt
      ),
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      stripeSubscriptionId: subscription.stripeSubscriptionId,
    },
    affiliate: affiliate && {
      profileId: affiliate.id,
      status: affiliate.status,
      pendingUsd: commissionSum('PENDING'),
      approvedUnpaidUsd: commissionSum('APPROVED'),
    },
    reseller: reseller && {
      profileId: reseller.id,
      status: reseller.status,
      partnerHandle: clean(reseller.partnerHandle),
    },
    deletionRequest: deletionRequest && {
      status: deletionRequest.status,
      requestedAt: deletionRequest.createdAt.toISOString(),
      confirmedAt: iso(deletionRequest.confirmedAt),
      expiresAt: deletionRequest.expiresAt.toISOString(),
    },
    appeal: appeal && {
      status: appeal.status,
      message: clean(appeal.message),
      addendum: cleanOrNull(appeal.addendum),
      locale: cleanOrNull(appeal.locale),
      submittedAt: appeal.submittedAt.toISOString(),
      reviewedAt: iso(appeal.reviewedAt),
      reviewedBy: actor(appeal.reviewedBy),
    },
    evidence: evidence.map((signal) => ({
      id: signal.id,
      createdAt: signal.createdAt.toISOString(),
      ruleId: clean(signal.ruleId),
      severity: signal.severity,
      points: signal.points,
      method: cleanOrNull(signal.method),
      route: cleanOrNull(signal.route),
      status: signal.status,
    })),
    audit: audit.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      actorType: row.actorType,
      actor: row.actorType === 'ADMIN' ? actor(row.actorId) : null,
      action: row.action,
      detail: detailLines(row.detail),
    })),
    gate,
  };
}
