/**
 * What an Admin may do with the accounts of a free sample cluster finding (order T2b): see each
 * one's sample, end an additional one, and give it back while its period still runs. Only an
 * Admin press calls these. Who is left alone is the definition the finding used
 * (`operation-service/src/trial-abuse`), checked again at the moment of the action.
 *
 * The review job can end a sample itself (order T2c). It records that on the finding
 * (`additionalData.automatic`), and such a sample is listed and restored here like one an Admin
 * ended. `operation-service/test/end-refusal-scenarios.ts` holds the job's refusals and these
 * together.
 *
 * Nothing here returns or logs anything about how accounts were linked.
 *
 * @module lib/sample-code/cluster-actions
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';
import { resolveUbConfig } from '@trading-alerts/types/user-ban';

import { prisma } from '@/lib/db/prisma';
import { resolveEmailLocale } from '@/lib/email/i18n/languages';
import { AdminApiError } from '@/lib/reseller/admin-api';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';

import { redactCodes } from './code-generator';
import {
  SAMPLE_CODE_SETTING_DEFINITIONS,
  parseSampleCodeSettingValue,
} from './config';
import {
  type SampleNotice,
  sampleEndedNotice,
  sampleRestoredNotice,
} from './end-notices';

export const SAMPLE_CLUSTER_PATTERN = 'SAMPLE_CODE_CLUSTER';
/** A payment that reached the account, whether or not it was later returned. */
export const SAMPLE_PAID_STATUSES = ['COMPLETED', 'REFUNDED'];

const ALLOWLIST_KEY = 'user_ban.allowlist';

export type SampleMemberState = 'RUNNING' | 'ENDED' | 'OVER' | 'NONE';

export interface SampleMember {
  userId: string;
  email: string | null;
  redeemedAt: string | null;
  endsAt: string | null;
  state: SampleMemberState;
  /** The first redeemer keeps their sample. */
  first: boolean;
  canEnd: boolean;
  canRestore: boolean;
  /** Why the sample is left alone, in words for the Admin. */
  blocker: string | null;
  /** The review job ended this sample, and no Admin has changed it since. */
  endedAutomatically: boolean;
  /** The review job suspended this account; User Ban says whether it still is. */
  suspendedAutomatically: boolean;
}

export interface SampleClusterView {
  /** Any reason here means no sample of this cluster may be ended. */
  exemptReasons: string[];
  members: SampleMember[];
}

export interface SampleActionInput {
  alertId: string;
  userId: string;
  reason: string;
  adminId: string;
  ipAddress: string | null;
}

interface Refusal {
  code: string;
  /** For the Admin's screen. */
  words: string;
  message: string;
}

const REFUSALS = {
  FIRST_MEMBER: {
    words: 'first redemption',
    message: 'The first redeemer keeps their sample',
  },
  CLUSTER_EXEMPT: {
    words: 'exempt cluster',
    message: 'This cluster is exempt: nothing may be ended',
  },
  STAFF_ACCOUNT: {
    words: 'staff account',
    message: 'A staff account is not changed',
  },
  PAYING_ACCOUNT: {
    words: 'paying account',
    message: 'A paying account is not changed',
  },
  SLIP_IN_REVIEW: {
    words: 'slip in review',
    message: 'This account has a payment slip waiting for review',
  },
  SAMPLE_NOT_RUNNING: {
    words: 'no running sample',
    message: 'This account has no running free sample',
  },
  NOT_ENDED_HERE: {
    words: 'not ended here',
    message: 'Only a sample ended here can be restored',
  },
  SAMPLE_PERIOD_OVER: {
    words: 'period is over',
    message: 'The free period of this sample is over',
  },
} as const;

type RefusalCode = keyof typeof REFUSALS;

const refusal = (code: RefusalCode): Refusal => ({ code, ...REFUSALS[code] });

const conflict = ({ code, message }: Refusal): AdminApiError =>
  new AdminApiError(409, code, message);

type Db = Prisma.TransactionClient;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// THE FINDING AND THE ACCOUNTS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface Finding {
  /** Oldest redemption first. */
  memberIds: string[];
  exemptReasons: string[];
}

const textsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

async function readFinding(db: Db, alertId: string): Promise<Finding> {
  const alert = await db.fraudAlert.findUnique({
    where: { id: alertId },
    select: { pattern: true, additionalData: true },
  });
  if (!alert) {
    throw new AdminApiError(404, 'ALERT_NOT_FOUND', 'Alert not found');
  }
  if (alert.pattern !== SAMPLE_CLUSTER_PATTERN) {
    throw new AdminApiError(
      409,
      'NOT_A_SAMPLE_CLUSTER',
      'This alert is not a free sample cluster'
    );
  }
  const data = alert.additionalData as {
    memberIds?: unknown;
    exemptReasons?: unknown;
  } | null;
  return {
    memberIds: textsOf(data?.memberIds),
    exemptReasons: textsOf(data?.exemptReasons),
  };
}

function requireMember(finding: Finding, userId: string): void {
  if (!finding.memberIds.includes(userId)) {
    throw new AdminApiError(
      404,
      'NOT_A_MEMBER',
      'This account is not part of this finding'
    );
  }
}

interface Account {
  id: string;
  email: string;
  role: string;
  isAffiliate: boolean;
  deletedAt: Date | null;
  tier: string;
  trialStatus: string;
  trialEndDate: Date | null;
}

interface Grant {
  path: string;
  endsAt: Date;
}

interface Context {
  finding: Finding;
  exemptReasons: string[];
  accounts: Map<string, Account>;
  grants: Map<string, Grant>;
  paying: Set<string>;
  slips: Set<string>;
  /** Accounts whose sample was ended here and not restored since; `marked` = grant marked. */
  ended: Map<string, { marked: boolean; automatic: boolean }>;
  suspended: Set<string>;
}

interface AutomaticRecord {
  userId?: unknown;
  action?: unknown;
  marked?: unknown;
}

/**
 * What the review job did to these accounts, from every finding's record: an account can stand in
 * more than one finding. The job never acts on an account an Admin has ended or restored, so its
 * end is older than any audit row of the account.
 */
async function readAutomatic(db: Db): Promise<AutomaticRecord[]> {
  const findings = await db.fraudAlert.findMany({
    where: { pattern: SAMPLE_CLUSTER_PATTERN },
    select: { additionalData: true },
  });
  return findings.flatMap((finding) => {
    const data = finding.additionalData as { automatic?: unknown } | null;
    return Array.isArray(data?.automatic)
      ? (data.automatic as AutomaticRecord[])
      : [];
  });
}

/** The exempt and allow lists and the cluster limit, as the finding's job reads them. */
async function readLimits(
  db: Db,
  now: Date
): Promise<{ listed: Set<string>; maxClusterSize: number }> {
  const exemptKey = SAMPLE_CODE_SETTING_DEFINITIONS.linkCheckExemptUserIds.key;
  const size = SAMPLE_CODE_SETTING_DEFINITIONS.trialAbuseMaxClusterSize;
  const rows = await db.systemConfig.findMany({
    where: { key: { in: [exemptKey, size.key, ALLOWLIST_KEY] } },
    select: { key: true, value: true },
  });
  const valueOf = (key: string): string | undefined =>
    rows.find((row) => row.key === key)?.value;

  const storedSize = valueOf(size.key);
  const parsedSize =
    storedSize === undefined
      ? undefined
      : parseSampleCodeSettingValue('trialAbuseMaxClusterSize', storedSize);
  const allowed = resolveUbConfig(ALLOWLIST_KEY, valueOf(ALLOWLIST_KEY))
    .value as Array<{ kind: string; value: string; expiresAt: string }>;

  return {
    listed: new Set([
      ...(valueOf(exemptKey) ?? '').split(/[\s,]+/).filter(Boolean),
      ...allowed
        .filter(
          (entry) =>
            entry.kind === 'user' && Date.parse(entry.expiresAt) > now.getTime()
        )
        .map((entry) => entry.value),
    ]),
    maxClusterSize:
      typeof parsedSize === 'number' ? parsedSize : Number(size.default),
  };
}

async function readContext(
  db: Db,
  finding: Finding,
  now: Date
): Promise<Context> {
  const ids = finding.memberIds;
  const theirs = { userId: { in: ids } };

  // one at a time: inside a transaction there is one connection
  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      email: true,
      role: true,
      isAffiliate: true,
      deletedAt: true,
      tier: true,
      trialStatus: true,
      trialEndDate: true,
    },
  });
  const grants = await db.trialGrant.findMany({
    where: theirs,
    select: { userId: true, path: true, endsAt: true },
  });
  const subscriptions = await db.subscription.findMany({
    where: theirs,
    select: { userId: true },
  });
  const payments = await db.payment.findMany({
    where: { ...theirs, status: { in: SAMPLE_PAID_STATUSES } },
    select: { userId: true },
  });
  const affiliates = await db.affiliateProfile.findMany({
    where: theirs,
    select: { userId: true },
  });
  const resellers = await db.resellerProfile.findMany({
    where: theirs,
    select: { userId: true },
  });
  const slips = await db.transferOrder.findMany({
    where: { ...theirs, status: 'PENDING_REVIEW' },
    select: { userId: true },
  });
  const history = await db.resellerAuditLog.findMany({
    where: {
      entityType: 'User',
      entityId: { in: ids },
      action: {
        in: [
          RESELLER_ADMIN_ACTION.SAMPLE_TRIAL_ENDED,
          RESELLER_ADMIN_ACTION.SAMPLE_TRIAL_RESTORED,
        ],
      },
    },
    select: { entityId: true, action: true, metadata: true },
    orderBy: { createdAt: 'asc' },
  });
  const limits = await readLimits(db, now);
  const automatic = await readAutomatic(db);

  const accounts = new Map<string, Account>(
    users.map((user) => [user.id, user])
  );
  const paying = new Set(
    [...subscriptions, ...payments].map((row) => row.userId)
  );
  const affiliate = new Set(affiliates.map((row) => row.userId));
  const reseller = new Set(resellers.map((row) => row.userId));
  const has = (test: (id: string) => boolean): boolean => ids.some(test);

  const reasons = [
    has((id) => paying.has(id)) && 'paying account',
    has((id) => accounts.get(id)?.role === 'ADMIN') && 'admin account',
    has((id) => affiliate.has(id) || accounts.get(id)?.isAffiliate === true) &&
      'affiliate account',
    has((id) => reseller.has(id)) && 'reseller account',
    has((id) => limits.listed.has(id)) && 'on an exempt list',
    ids.length > limits.maxClusterSize && 'more accounts than the limit',
    has((id) => !accounts.has(id)) && 'account not found',
  ].filter((reason): reason is string => typeof reason === 'string');

  const ended: Context['ended'] = new Map();
  const suspended = new Set<string>();
  for (const entry of automatic) {
    const userId = entry.userId;
    if (typeof userId !== 'string') continue;
    if (entry.action === 'ENDED') {
      ended.set(userId, { marked: entry.marked === true, automatic: true });
    } else if (entry.action === 'BANNED') {
      suspended.add(userId);
    }
  }
  for (const row of history) {
    if (row.action === RESELLER_ADMIN_ACTION.SAMPLE_TRIAL_ENDED) {
      const metadata = row.metadata as { marked?: unknown } | null;
      ended.set(row.entityId, {
        marked: metadata?.marked === true,
        automatic: false,
      });
    } else {
      ended.delete(row.entityId);
    }
  }

  return {
    finding,
    // what the finding itself called exempt stays exempt
    exemptReasons: [...new Set([...reasons, ...finding.exemptReasons])],
    accounts,
    grants: new Map(grants.map((grant) => [grant.userId, grant])),
    paying,
    slips: new Set(slips.map((row) => row.userId)),
    ended,
    suspended,
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// WHAT MAY BE DONE
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function stateOf(
  context: Context,
  userId: string,
  now: Date
): SampleMemberState {
  const account = context.accounts.get(userId);
  const grant = context.grants.get(userId);
  if (grant?.path !== 'sample_code') return 'NONE';
  if (
    account?.tier === 'PRO' &&
    account.trialStatus === 'ACTIVE' &&
    grant.endsAt > now &&
    account.trialEndDate !== null &&
    account.trialEndDate > now
  ) {
    return 'RUNNING';
  }
  return context.ended.has(userId) &&
    account?.tier === 'FREE' &&
    account.trialStatus === 'EXPIRED'
    ? 'ENDED'
    : 'OVER';
}

/** Why this member's sample may not be ended, or null when it may. */
function endRefusal(
  context: Context,
  userId: string,
  now: Date
): Refusal | null {
  if (context.finding.memberIds[0] === userId) return refusal('FIRST_MEMBER');
  if (context.exemptReasons.length > 0) return refusal('CLUSTER_EXEMPT');
  if (context.accounts.get(userId)?.role !== 'USER') {
    return refusal('STAFF_ACCOUNT');
  }
  if (context.slips.has(userId)) return refusal('SLIP_IN_REVIEW');
  if (stateOf(context, userId, now) !== 'RUNNING') {
    return refusal('SAMPLE_NOT_RUNNING');
  }
  return null;
}

/**
 * Why this member's sample may not be given back, or null when it may. The rest of the cluster
 * does not matter: restoring only returns what was taken.
 */
function restoreRefusal(
  context: Context,
  userId: string,
  now: Date
): Refusal | null {
  if (!context.ended.has(userId)) return refusal('NOT_ENDED_HERE');
  const grant = context.grants.get(userId);
  if (grant?.path !== 'sample_code' || grant.endsAt <= now) {
    return refusal('SAMPLE_PERIOD_OVER');
  }
  if (context.accounts.get(userId)?.role !== 'USER') {
    return refusal('STAFF_ACCOUNT');
  }
  if (context.paying.has(userId)) return refusal('PAYING_ACCOUNT');
  return null;
}

export async function readSampleCluster(
  alertId: string,
  now: Date = new Date()
): Promise<SampleClusterView> {
  const finding = await readFinding(prisma, alertId);
  const context = await readContext(prisma, finding, now);
  const codes = await prisma.sampleCode.findMany({
    where: { redeemedByUserId: { in: finding.memberIds } },
    select: { redeemedByUserId: true, redeemedAt: true },
  });
  const redeemedAt = new Map(
    codes.map((code) => [code.redeemedByUserId, code.redeemedAt])
  );

  return {
    exemptReasons: context.exemptReasons,
    members: finding.memberIds.map((userId, index) => {
      const state = stateOf(context, userId, now);
      const blocked =
        state === 'RUNNING'
          ? endRefusal(context, userId, now)
          : state === 'ENDED'
            ? restoreRefusal(context, userId, now)
            : null;
      return {
        userId,
        email: context.accounts.get(userId)?.email ?? null,
        redeemedAt: redeemedAt.get(userId)?.toISOString() ?? null,
        endsAt: context.grants.get(userId)?.endsAt.toISOString() ?? null,
        state,
        first: index === 0,
        canEnd: state === 'RUNNING' && !blocked,
        canRestore: state === 'ENDED' && !blocked,
        blocker: blocked?.words ?? null,
        endedAutomatically:
          state === 'ENDED' && context.ended.get(userId)?.automatic === true,
        suspendedAutomatically: context.suspended.has(userId),
      };
    }),
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// END AND RESTORE
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * The account's row is locked first, as a redemption locks it, so a second press or a change to
 * the account waits and is then seen.
 */
async function lockAndRead(
  tx: Db,
  input: SampleActionInput,
  now: Date
): Promise<Context> {
  const finding = await readFinding(tx, input.alertId);
  requireMember(finding, input.userId);
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE`;
  return readContext(tx, finding, now);
}

async function writeNotice(
  tx: Db,
  userId: string,
  notice: SampleNotice,
  link: string
): Promise<void> {
  await tx.notification.create({
    data: {
      userId,
      type: 'SUBSCRIPTION',
      priority: 'HIGH',
      link,
      ...notice,
    },
  });
}

async function localeOf(tx: Db, userId: string) {
  const row = await tx.userPreferences.findUnique({
    where: { userId },
    select: { preferences: true },
  });
  return resolveEmailLocale(
    (row?.preferences ?? null) as Record<string, unknown> | null
  );
}

async function writeAudit(
  tx: Db,
  input: SampleActionInput,
  action: string,
  metadata: Record<string, boolean> = {}
): Promise<void> {
  await writeResellerAudit(tx, {
    resellerId: null,
    actorId: input.adminId,
    action,
    entityType: 'User',
    entityId: input.userId,
    metadata: {
      alertId: input.alertId,
      reason: redactCodes(input.reason),
      ...metadata,
    },
    ipAddress: input.ipAddress,
  });
}

/**
 * The account returns to the Free plan. The grant keeps its dates and is marked as a duplicate
 * unless it already has a mark. No outbox event: the downgrade event mails a cancellation.
 */
export async function endMemberSample(
  input: SampleActionInput,
  now: Date = new Date()
): Promise<void> {
  const { userId } = input;
  await prisma.$transaction(async (tx) => {
    const context = await lockAndRead(tx, input, now);
    const blocked = endRefusal(context, userId, now);
    if (blocked) throw conflict(blocked);

    // every condition is in the write as well
    const changed = await tx.user.updateMany({
      where: {
        id: userId,
        role: 'USER',
        isAffiliate: false,
        tier: 'PRO',
        trialStatus: 'ACTIVE',
        trialEndDate: { gt: now },
      },
      data: { tier: 'FREE', trialStatus: 'EXPIRED' },
    });
    if (changed.count !== 1) throw conflict(refusal('SAMPLE_NOT_RUNNING'));

    const marked = await tx.trialGrant.updateMany({
      where: { userId, path: 'sample_code', excluded: null },
      data: { excluded: 'duplicate' },
    });
    await writeNotice(
      tx,
      userId,
      sampleEndedNotice(await localeOf(tx, userId)),
      '/settings/help'
    );
    await writeAudit(tx, input, RESELLER_ADMIN_ACTION.SAMPLE_TRIAL_ENDED, {
      marked: marked.count === 1,
    });
  });
}

/** Gives back the rest of the period this action took, never more. */
export async function restoreMemberSample(
  input: SampleActionInput,
  now: Date = new Date()
): Promise<void> {
  const { userId } = input;
  await prisma.$transaction(async (tx) => {
    const context = await lockAndRead(tx, input, now);
    const blocked = restoreRefusal(context, userId, now);
    if (blocked) throw conflict(blocked);
    const { endsAt } = context.grants.get(userId) as Grant;

    const changed = await tx.user.updateMany({
      where: { id: userId, role: 'USER', tier: 'FREE', trialStatus: 'EXPIRED' },
      data: { tier: 'PRO', trialStatus: 'ACTIVE', trialEndDate: endsAt },
    });
    if (changed.count !== 1) throw conflict(refusal('NOT_ENDED_HERE'));

    if (context.ended.get(userId)?.marked) {
      await tx.trialGrant.updateMany({
        where: { userId, excluded: 'duplicate' },
        data: { excluded: null },
      });
    }
    await writeNotice(
      tx,
      userId,
      sampleRestoredNotice(await localeOf(tx, userId), endsAt),
      '/settings/billing'
    );
    await writeAudit(tx, input, RESELLER_ADMIN_ACTION.SAMPLE_TRIAL_RESTORED);
  });
}
