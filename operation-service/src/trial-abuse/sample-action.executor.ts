/**
 * Order T2c: carries out what `sample-actions.ts` allows. Nothing happens unless the kill switch is
 * readable and off, looked at again before every account, and the database role holds every
 * privilege an action needs. What was done is written on the finding, which the Admin's screens
 * read. A log line holds no hash, address or e-mail.
 */

import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { resolveEmailLocale } from '../email/i18n/languages';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UserBanService } from '../user-ban/user-ban.service';

import { sampleEndedNotice } from './end-notices';
import {
  endRefusal,
  planSampleActions,
  type PlannedAction,
  type SampleAccountState,
} from './sample-actions';
import type { SampleCluster } from './sample-clusters';
import { SampleActionStore } from './sample-action.store';
import {
  SAMPLE_CLUSTER_PATTERN,
  SAMPLE_REVIEW_WINDOW_DAYS,
} from './trial-abuse.settings';

/** The Redis key of the user-ban kill switch (`lib/admin/user-ban/kill-switch.ts` writes it). */
export const UB_KILL_KEY = 'ub:kill';
const KILL_READ_TIMEOUT_MS = 2_000;
const BAN_RULE = 'UB-TRIAL-003';
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** One line of `additionalData.automatic` on a finding. The web app reads it. */
export interface AutomaticRecord {
  userId: string;
  action: 'ENDED' | 'BANNED' | 'LEFT';
  at: string;
  /** ENDED: this end set the grant's mark, so a restore clears it. */
  marked?: boolean;
}

export interface Finding {
  alertId: string;
  cluster: SampleCluster;
}

export interface ApplyInput {
  findings: Finding[];
  minBanClusterSize: number;
  maxActionsPerDay: number;
  /** A fresh reading of why a cluster is exempt, made right before it is acted on. */
  exemptionsNow: (memberIds: string[]) => Promise<string[]>;
  now: Date;
}

export interface ApplyResult {
  ended: number;
  banned: number;
}

interface History {
  /** Acted on or left before, ended or restored by Admin, ever banned, or dismissed. */
  decided: Set<string>;
  actedToday: Set<string>;
  /** What each finding itself called exempt stays exempt, as the Admin's screen has it. */
  recordedExempt: Map<string, string[]>;
}

type Client = Pick<
  Prisma.TransactionClient,
  'user' | 'trialGrant' | 'transferOrder'
>;

const dateInWords = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const kindOf = (error: unknown): string =>
  error instanceof Error ? error.name : 'unknown';

const listOf = (value: unknown): string[] =>
  Array.isArray(value) ? (value as string[]) : [];

/** The entries of one write, in words for the Admin's screen. */
function inWords(entries: AutomaticRecord[], now: Date): string {
  const of = (action: AutomaticRecord['action']): string =>
    entries
      .filter((entry) => entry.action === action)
      .map((entry) => entry.userId)
      .join(', ');
  const ended = of('ENDED');
  const banned = of('BANNED');
  const left = of('LEFT');
  const sentences: string[] = [];
  const done = [
    ended && `ended the sample of ${ended}`,
    banned && `suspended ${banned}`,
  ].filter(Boolean);
  if (done.length > 0) {
    sentences.push(
      `Done automatically on ${dateInWords.format(now)}: ${done.join('; ')}.`
    );
  }
  if (left) sentences.push(`Left to Admin, daily limit reached: ${left}.`);
  return sentences.join(' ');
}

@Injectable()
export class SampleActionExecutor {
  private readonly logger = new Logger(SampleActionExecutor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly bans: UserBanService,
    private readonly store: SampleActionStore
  ) {}

  async apply(input: ApplyInput): Promise<ApplyResult> {
    const result: ApplyResult = { ended: 0, banned: 0 };
    if (input.findings.length === 0 || !(await this.killSwitchIsOff())) {
      return result;
    }
    const missing = await this.store.missingGrants(this.prisma);
    if (missing.length > 0) {
      this.logger.error(
        `free sample actions not taken: the database role lacks ${missing.join(', ')}`
      );
      return result;
    }

    const history = await this.history(input);
    let left = input.maxActionsPerDay - history.actedToday.size;

    for (const finding of input.findings) {
      const { cluster, alertId } = finding;
      const plan = planSampleActions({
        memberIds: cluster.memberIds,
        links: cluster.links,
        exemptReasons: [
          ...cluster.exemptReasons,
          ...(history.recordedExempt.get(alertId) ?? []),
        ],
        states: await this.states(this.prisma, cluster.memberIds),
        decided: history.decided,
        minBanClusterSize: input.minBanClusterSize,
        actionsLeft: left,
        now: input.now,
      });
      if (plan.actions.length === 0 && plan.overLimit.length === 0) continue;
      if ((await input.exemptionsNow(cluster.memberIds)).length > 0) continue;

      let failed = false;
      for (const action of plan.actions) {
        if (!(await this.killSwitchIsOff())) return result;
        try {
          const done = await this.carryOut(action, alertId, input.now);
          result.ended += done.ended ? 1 : 0;
          result.banned += done.banned ? 1 : 0;
          if (done.ended || done.banned) {
            left -= 1;
            history.decided.add(action.userId);
          }
        } catch (error) {
          failed = true;
          // the kind only: a database error's message can quote the values of a query
          this.logger.error(
            `free sample action failed for ${action.userId} (${kindOf(error)})`
          );
        }
      }
      // after a failure the limit may not be used up: the next run plans the rest again
      if (plan.overLimit.length > 0 && !failed) {
        const at = input.now.toISOString();
        await this.prisma.$transaction((tx) =>
          this.write(
            tx,
            alertId,
            plan.overLimit.map((userId) => ({ userId, action: 'LEFT', at })),
            input.now
          )
        );
        for (const userId of plan.overLimit) history.decided.add(userId);
      }
    }
    if (result.ended || result.banned) {
      this.logger.log(
        `free sample review ended ${result.ended}, suspended ${result.banned}`
      );
    }
    return result;
  }

  /** True only when Redis answered that the key is not there. */
  private async killSwitchIsOff(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const found = await Promise.race([
        this.redis.getClient().exists(UB_KILL_KEY),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('no answer')),
            KILL_READ_TIMEOUT_MS
          );
        }),
      ]);
      if (found === 0) return true;
      this.logger.warn('free sample actions not taken: the kill switch is set');
    } catch (error) {
      this.logger.warn(
        `free sample actions not taken: the kill switch cannot be read (${kindOf(error)})`
      );
    } finally {
      clearTimeout(timer);
    }
    return false;
  }

  private async history(input: ApplyInput): Promise<History> {
    const ids = [
      ...new Set(input.findings.flatMap(({ cluster }) => cluster.memberIds)),
    ];
    const now = input.now.getTime();
    const dayAgo = new Date(now - DAY_MS);
    const history: History = {
      decided: new Set(),
      actedToday: new Set(),
      recordedExempt: new Map(),
    };

    const alerts = await this.prisma.fraudAlert.findMany({
      where: {
        pattern: SAMPLE_CLUSTER_PATTERN,
        createdAt: {
          gte: new Date(now - SAMPLE_REVIEW_WINDOW_DAYS * DAY_MS),
        },
      },
      select: { id: true, status: true, additionalData: true },
    });
    for (const alert of alerts) {
      const data = (alert.additionalData ?? {}) as Record<string, unknown>;
      history.recordedExempt.set(alert.id, listOf(data['exemptReasons']));
      if (alert.status === 'DISMISSED') {
        for (const id of listOf(data['memberIds'])) history.decided.add(id);
      }
      for (const entry of (data['automatic'] ?? []) as AutomaticRecord[]) {
        history.decided.add(entry.userId);
        if (
          entry.action !== 'LEFT' &&
          Date.parse(entry.at) > dayAgo.getTime()
        ) {
          history.actedToday.add(entry.userId);
        }
      }
    }

    for (const id of await this.store.adminSampleIds(this.prisma, ids)) {
      history.decided.add(id);
    }
    const cases = await this.prisma.userBanCase.findMany({
      where: { userId: { in: ids } },
      select: { userId: true },
    });
    for (const banCase of cases) history.decided.add(banCase.userId);
    // counted even when the record on the finding was never written
    const recent = await this.prisma.userBanCase.findMany({
      where: { trigger: 'AUTO_CRITICAL', bannedAt: { gte: dayAgo } },
      select: { userId: true, ruleIds: true },
    });
    for (const banCase of recent) {
      if (banCase.ruleIds.includes(BAN_RULE)) {
        history.actedToday.add(banCase.userId);
      }
    }
    return history;
  }

  private async states(
    client: Client,
    userIds: string[]
  ): Promise<Map<string, SampleAccountState>> {
    // one at a time: inside a transaction there is one connection
    const users = await client.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        role: true,
        tier: true,
        trialStatus: true,
        trialEndDate: true,
      },
    });
    const grants = await client.trialGrant.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, path: true, endsAt: true },
    });
    const slips = await client.transferOrder.findMany({
      where: { userId: { in: userIds }, status: 'PENDING_REVIEW' },
      select: { userId: true },
    });
    const endsAt = new Map(
      grants
        .filter((grant) => grant.path === 'sample_code')
        .map((grant) => [grant.userId, grant.endsAt])
    );
    const waiting = new Set(slips.map((slip) => slip.userId));
    return new Map(
      users.map((user) => [
        user.id,
        {
          role: user.role,
          tier: user.tier,
          trialStatus: user.trialStatus,
          trialEndDate: user.trialEndDate,
          sampleEndsAt: endsAt.get(user.id) ?? null,
          slipInReview: waiting.has(user.id),
        },
      ])
    );
  }

  /**
   * The ban first: it is one transaction of its own, so when it fails nothing has changed and the
   * next run tries the account again. Then the sample, with every condition read again.
   */
  private async carryOut(
    action: PlannedAction,
    alertId: string,
    now: Date
  ): Promise<{ ended: boolean; banned: boolean }> {
    const { userId } = action;
    const at = now.toISOString();
    const entries: AutomaticRecord[] = [];
    if (action.ban) {
      const { outcome } = await this.bans.ban({
        userId,
        actor: { type: 'SYSTEM' },
        trigger: 'AUTO_CRITICAL',
        mode: 'enforce',
        ruleIds: [BAN_RULE],
        summary: `Linked free samples, rule ${BAN_RULE}. Finding ${alertId}.`,
        reason: 'linked free samples',
      });
      // suspended meanwhile: that decision is someone else's, and the account is left to it
      if (outcome !== 'banned') return { ended: false, banned: false };
      entries.push({ userId, action: 'BANNED', at });
    }

    const ended = await this.prisma.$transaction(async (tx) => {
      const marked = action.end ? await this.endSample(tx, userId, now) : null;
      if (marked !== null) {
        entries.push({ userId, action: 'ENDED', at, marked });
      }
      if (entries.length > 0) await this.write(tx, alertId, entries, now);
      return marked !== null;
    });
    return { ended, banned: action.ban };
  }

  /**
   * The Admin button's write, without the reseller audit: the finding records it instead. Returns
   * whether this end set the grant's mark, or null when the sample may no longer be ended.
   */
  private async endSample(
    tx: Prisma.TransactionClient,
    userId: string,
    now: Date
  ): Promise<boolean | null> {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const state = (await this.states(tx, [userId])).get(userId);
    if (endRefusal({ first: false, exempt: false, state, now }) !== null) {
      return null;
    }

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
    if (changed.count !== 1) return null;

    const marked = await tx.trialGrant.updateMany({
      where: { userId, path: 'sample_code', excluded: null },
      data: { excluded: 'duplicate' },
    });
    const row = await tx.userPreferences.findUnique({
      where: { userId },
      select: { preferences: true },
    });
    const locale = resolveEmailLocale(
      (row?.preferences ?? null) as Record<string, unknown> | null
    );
    // the in-app notice only, like an Admin's end
    await tx.notification.create({
      data: {
        userId,
        type: 'SUBSCRIPTION',
        priority: 'HIGH',
        link: '/settings/help',
        ...sampleEndedNotice(locale),
      },
    });
    return marked.count === 1;
  }

  private async write(
    tx: Prisma.TransactionClient,
    alertId: string,
    entries: AutomaticRecord[],
    now: Date
  ): Promise<void> {
    const alert = await tx.fraudAlert.findUnique({
      where: { id: alertId },
      select: { description: true, additionalData: true },
    });
    if (!alert) return;
    const data = (alert.additionalData ?? {}) as Record<string, unknown>;
    const automatic = [
      ...((data['automatic'] ?? []) as AutomaticRecord[]),
      ...entries,
    ];
    await tx.fraudAlert.update({
      where: { id: alertId },
      data: {
        additionalData: {
          ...data,
          automatic,
        } as unknown as Prisma.InputJsonObject,
        description: `${alert.description.replace(', record only.', '.')} ${inWords(entries, now)}`,
      },
    });
  }
}
