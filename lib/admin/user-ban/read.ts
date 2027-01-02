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

import { REVIEW_ACTION, reviewedUpTo } from './reviews';
import {
  BAN_PAGE_SIZE,
  BAN_SEARCH_LIMIT,
  type BanAccountType,
  type BanActor,
  type BanBlock,
  type BanBlockList,
  type BanCandidate,
  type BanCaseDetail,
  type BanCaseList,
  type BanCaseRow,
  type BanGate,
  type BanLinkedAccount,
  type BanListQuery,
  type BanSearchQuery,
  type BanSignupList,
  type BanSummary,
  type BanTab,
  type BanWatchList,
  type BanWatchMatch,
  type BanWatchRow,
} from './types';

/** The longest a case page waits for Redis before it says the gate is unknown. */
const GATE_TIMEOUT_MS = 1_000;
const EVIDENCE_LIMIT = 100;
const AUDIT_LIMIT = 200;
/** The most sightings read for "other accounts seen on the same browser". */
const LINK_LIMIT = 100;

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

export function clean(value: string): string {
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

/** The paging fields of a list, `pageSize` rows of it to a page. */
const paging = (page: number, total: number) => ({
  total,
  page,
  pageSize: BAN_PAGE_SIZE,
  totalPages: Math.max(1, Math.ceil(total / BAN_PAGE_SIZE)),
});

/** The references of these cases, by id. */
async function caseRefs(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.userBanCase.findMany({
    where: { id: { in: ids } },
    select: { id: true, ref: true },
  });
  return new Map(rows.map((row) => [row.id, row.ref]));
}

/**
 * The sign-ups the guard refused or sent to review, newest first (order UB-5c). The record holds
 * hashes only; none of them is read.
 */
export async function listSignupEvents(
  query: BanSearchQuery
): Promise<BanSignupList> {
  const where: Prisma.SignupBlockEventWhereInput = query.q
    ? { ref: { contains: query.q, mode: 'insensitive' } }
    : {};
  const [total, events] = await Promise.all([
    prisma.signupBlockEvent.count({ where }),
    prisma.signupBlockEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * BAN_PAGE_SIZE,
      take: BAN_PAGE_SIZE,
      select: {
        ref: true,
        createdAt: true,
        decision: true,
        score: true,
        provider: true,
        caseIds: true,
        status: true,
      },
    }),
  ]);
  const refs = await caseRefs([
    ...new Set(events.flatMap((event) => event.caseIds)),
  ]);
  return {
    signups: events.map((event) => ({
      ref: event.ref,
      createdAt: event.createdAt.toISOString(),
      decision: event.decision,
      score: event.score,
      provider: clean(event.provider),
      cases: event.caseIds.flatMap((id) => refs.get(id) ?? []),
      status: event.status,
      canAllow: event.decision === 'BLOCK' && event.status === 'OPEN',
    })),
    ...paging(query.page, total),
  };
}

/**
 * The block-list entries in force, grouped by the case that made them, the newest first (order
 * UB-5c). An entry says what kind it is; the value behind it is never read.
 */
export async function listBlockList(
  query: BanSearchQuery
): Promise<BanBlockList> {
  const named = query.q
    ? await prisma.userBanCase.findMany({
        where: { ref: { contains: query.q, mode: 'insensitive' } },
        select: { id: true },
      })
    : null;
  const where: Prisma.BlockedIdentityWhereInput = {
    revokedAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    ...(named ? { caseId: { in: named.map((row) => row.id) } } : {}),
  };
  const [all, page] = await Promise.all([
    prisma.blockedIdentity.findMany({
      where,
      distinct: ['caseId'],
      select: { caseId: true },
    }),
    prisma.blockedIdentity.groupBy({
      by: ['caseId'],
      where,
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: 'desc' } },
      skip: (query.page - 1) * BAN_PAGE_SIZE,
      take: BAN_PAGE_SIZE,
    }),
  ]);
  const ids = page.map((group) => group.caseId);
  const [entries, refs] = await Promise.all([
    prisma.blockedIdentity.findMany({
      where: { ...where, caseId: { in: ids } },
      orderBy: [{ createdAt: 'asc' }, { kind: 'asc' }],
      select: {
        id: true,
        caseId: true,
        kind: true,
        createdAt: true,
        expiresAt: true,
        shared: true,
      },
    }),
    caseRefs(ids),
  ]);
  return {
    cases: ids.map((caseId) => ({
      caseRef: refs.get(caseId) ?? null,
      entries: entries
        .filter((entry) => entry.caseId === caseId)
        .map((entry) => ({
          id: entry.id,
          kind: entry.kind,
          createdAt: entry.createdAt.toISOString(),
          expiresAt: iso(entry.expiresAt),
          shared: entry.shared,
        })),
    })),
    ...paging(query.page, all.length),
  };
}

/**
 * Other accounts seen on a browser this account used (order UB-5c, design §12.7). The browser
 * hashes are only matched here; neither they nor the accounts' ids go out.
 */
async function linkedAccountsOf(userId: string): Promise<BanLinkedAccount[]> {
  const own = await prisma.deviceUserLink.findMany({
    where: { userId },
    select: { didHash: true },
  });
  if (own.length === 0) return [];
  const sightings = await prisma.deviceUserLink.findMany({
    where: {
      didHash: { in: own.map((link) => link.didHash) },
      userId: { not: userId },
    },
    orderBy: { lastSeenAt: 'desc' },
    take: LINK_LIMIT,
    select: { userId: true, didHash: true, lastSeenAt: true },
  });
  // Newest first, so an account's first sighting is its latest.
  const accounts = new Map<string, { lastSeenAt: Date; on: Set<string> }>();
  for (const { userId: id, didHash, lastSeenAt } of sightings) {
    const account = accounts.get(id) ?? { lastSeenAt, on: new Set<string>() };
    account.on.add(didHash);
    accounts.set(id, account);
  }
  const ids = [...accounts.keys()];
  if (ids.length === 0) return [];
  const [users, cases] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, email: true, tier: true, accountStatus: true },
    }),
    prisma.userBanCase.findMany({
      where: { userId: { in: ids } },
      orderBy: { bannedAt: 'desc' },
      select: { userId: true, ref: true },
    }),
  ]);
  const userById = new Map(users.map((user) => [user.id, user]));
  return [...accounts].flatMap(([id, { lastSeenAt, on }]) => {
    const user = userById.get(id);
    if (!user) return [];
    return [
      {
        maskedEmail: maskEmail(user.email),
        tier: user.tier,
        accountStatus: user.accountStatus,
        lastSeenAt: lastSeenAt.toISOString(),
        sharedBrowsers: on.size,
        caseRef: cases.find((found) => found.userId === id)?.ref ?? null,
      },
    ];
  });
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

  const [commissions, actors, gate, linkedAccounts] = await Promise.all([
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
    linkedAccountsOf(userId),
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
    linkedAccounts,
    gate,
  };
}

/** The newest flagged signals that the Watchlist looks through. */
const WATCH_SCAN_LIMIT = 2_000;
/** The most routes named for one account. */
const WATCH_ROUTES = 10;
/** The most matched inputs shown for one account. */
const WATCH_MATCHES = 5;
const CLOCK_MARGIN_MS = 86_400_000;

const VERDICT_RANK = { flagged: 0, watch: 1, would_ban: 2 } as const;

interface Verdict {
  verdict: BanWatchRow['verdict'];
  score: number;
  match: Omit<BanWatchMatch, 'ruleId' | 'at'> | null;
  /** Tries the rule had counted when the record was made. */
  tries: number | null;
}

interface Flagged {
  verdict: BanWatchRow['verdict'];
  score: number;
  /** The newest flagged signal's time: what is shown if the rows are gone before the count. */
  at: Date;
  matches: BanWatchMatch[];
  /** The most tries recorded for each rule that counts them. */
  tries: Map<string, number>;
}

/**
 * What one stored signal says: the verdict it reached, the input it matched or the tries it
 * counted, or null when it did none of these.
 */
function verdictOfSignal(evidence: Prisma.JsonValue): Verdict | null {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return null;
  }
  const { verdict, score, field, matchClass, excerpt, attempts } = evidence;
  const match =
    typeof matchClass === 'string'
      ? {
          field: clean(typeof field === 'string' ? field : ''),
          matchClass: clean(matchClass),
          extract: clean(typeof excerpt === 'string' ? excerpt : ''),
        }
      : null;
  const reached = verdict === 'watch' || verdict === 'would_ban';
  const tries = typeof attempts === 'number' ? attempts : null;
  if (!reached && !match && tries === null) return null;
  return {
    verdict: reached ? verdict : 'flagged',
    score: typeof score === 'number' ? score : 0,
    match,
    tries,
  };
}

/** Adds what one more (older) signal of an account says. */
function addSignal(
  before: Flagged | undefined,
  found: Verdict,
  ruleId: string,
  at: Date
): Flagged {
  const account = before ?? {
    verdict: found.verdict,
    score: 0,
    at,
    matches: [],
    tries: new Map<string, number>(),
  };
  if (VERDICT_RANK[found.verdict] > VERDICT_RANK[account.verdict]) {
    account.verdict = found.verdict;
  }
  account.score = Math.max(account.score, found.score);
  if (found.tries !== null) {
    account.tries.set(
      ruleId,
      Math.max(found.tries, account.tries.get(ruleId) ?? 0)
    );
  }
  const { match } = found;
  if (
    match &&
    account.matches.length < WATCH_MATCHES &&
    !account.matches.some(
      (seen) =>
        seen.ruleId === ruleId &&
        seen.field === match.field &&
        seen.extract === match.extract
    )
  ) {
    account.matches.push({ ruleId, ...match, at: at.toISOString() });
  }
  return account;
}

/**
 * How far each account has been reviewed. A review is written after the signals it covers, so one
 * written before the oldest signal read cannot cover any of them; a day is allowed for the clocks.
 */
async function readReviewedUpTo(
  oldest: Date | undefined
): Promise<Map<string, Date>> {
  if (!oldest) return new Map();
  const rows = await prisma.userBanAuditLog.findMany({
    where: {
      caseId: null,
      action: REVIEW_ACTION,
      createdAt: { gte: new Date(oldest.getTime() - CLOCK_MARGIN_MS) },
    },
    select: { detail: true },
  });
  return reviewedUpTo(rows);
}

/**
 * The accounts whose stored signals reached "watch" or "would ban" (design §11.1, order UB-6a),
 * that sent hostile input (order UB-6b) or made repeated tries (order UB-6c1), the most recently
 * flagged first. A signal charged to nobody names no account. Signals an administrator has
 * reviewed count no more: the account is back with the first newer one (order UB-7d1).
 */
export async function listWatchlist(page: number): Promise<BanWatchList> {
  const flagged = await prisma.securitySignal.findMany({
    where: {
      userId: { not: null },
      attributable: true,
      OR: [
        { evidence: { path: ['verdict'], equals: 'would_ban' } },
        { evidence: { path: ['verdict'], equals: 'watch' } },
        // Every match class is `<kind>.<name>`.
        { evidence: { path: ['matchClass'], string_contains: '.' } },
        { evidence: { path: ['attempts'], gt: 0 } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: WATCH_SCAN_LIMIT,
    select: { userId: true, ruleId: true, evidence: true, createdAt: true },
  });

  const reviewed = await readReviewedUpTo(
    flagged[flagged.length - 1]?.createdAt
  );
  const byUser = new Map<string, Flagged>();
  for (const signal of flagged) {
    const found = verdictOfSignal(signal.evidence);
    if (!found || !signal.userId) continue;
    const upTo = reviewed.get(signal.userId);
    if (upTo && signal.createdAt <= upTo) continue;
    byUser.set(
      signal.userId,
      addSignal(
        byUser.get(signal.userId),
        found,
        signal.ruleId,
        signal.createdAt
      )
    );
  }

  const ids = [...byUser.keys()].slice(
    (page - 1) * BAN_PAGE_SIZE,
    page * BAN_PAGE_SIZE
  );
  // The rows show only what is newer than the account's last review.
  const seen = ids.flatMap((userId) => {
    const upTo = reviewed.get(userId);
    return upTo ? [{ userId, createdAt: { lte: upTo } }] : [];
  });
  const [groups, users] = ids.length
    ? await Promise.all([
        prisma.securitySignal.groupBy({
          by: ['userId', 'ruleId', 'route'],
          where: {
            userId: { in: ids },
            attributable: true,
            ...(seen.length > 0 && { NOT: seen }),
          },
          _count: { _all: true },
          _min: { createdAt: true },
          _max: { createdAt: true },
        }),
        prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, email: true },
        }),
      ])
    : [[], []];
  const emails = new Map(users.map((user) => [user.id, user.email]));

  const accounts = ids.map((userId): BanWatchRow => {
    const own = groups.filter((group) => group.userId === userId);
    const routes = new Map<string, number>();
    for (const group of own) {
      if (!group.route) continue;
      routes.set(
        group.route,
        (routes.get(group.route) ?? 0) + group._count._all
      );
    }
    const { verdict, score, at, matches, tries } = byUser.get(userId)!;
    const times = (pick: (g: (typeof own)[number]) => Date | null): number[] =>
      own.flatMap((g) => pick(g)?.getTime() ?? []);
    const firsts = times((g) => g._min.createdAt);
    const lasts = times((g) => g._max.createdAt);
    return {
      userId,
      maskedEmail: maskEmail(emails.get(userId)),
      verdict,
      score,
      signals: own.reduce((sum, group) => sum + group._count._all, 0),
      rules: [...new Set(own.map((group) => group.ruleId))].sort(),
      routes: [...routes]
        .sort((a, b) => b[1] - a[1])
        .slice(0, WATCH_ROUTES)
        .map(([route]) => clean(route)),
      matches,
      ...(tries.size > 0 && { attempts: Object.fromEntries(tries) }),
      firstAt: new Date(
        firsts.length ? Math.min(...firsts) : at.getTime()
      ).toISOString(),
      lastAt: new Date(
        lasts.length ? Math.max(...lasts) : at.getTime()
      ).toISOString(),
    };
  });

  return { accounts, ...paging(page, byUser.size) };
}
