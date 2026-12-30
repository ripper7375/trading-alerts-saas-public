/**
 * Order T2a: the free sample review. It reads the redemptions of the last 90 days and records one
 * `FraudAlert` per cluster for the Admin's fraud-alert screen, again only when a cluster gains a
 * member. It changes no user, grant, subscription or ban. With `trial_abuse.mode` off it reads and
 * writes nothing. An alert and a log line hold no hash, address or e-mail.
 */

import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { ResellerProfileStore } from '../user-ban/reseller-profile.store';
import { UserBanConfigService } from '../user-ban/user-ban-config.service';

import {
  findSampleClusters,
  type AccountFacts,
  type AccountLink,
  type SampleCluster,
  type SampleRedemption,
} from './sample-clusters';
import {
  EXEMPT_IDS_KEY,
  TRIAL_ABUSE_SETTINGS,
  idListOf,
  trialAbuseModeOf,
  wholeNumberOf,
  type TrialAbuseMode,
} from './trial-abuse.settings';

export const SAMPLE_CLUSTER_PATTERN = 'SAMPLE_CODE_CLUSTER';
/** The redeemer's values are purged after this long, so there is nothing older to compare. */
export const SAMPLE_REVIEW_WINDOW_DAYS = 90;

const DAY_MS = 86_400_000;
/** A payment that reached the account, whether or not it was later returned. */
const PAID_STATUSES = ['COMPLETED', 'REFUNDED'];
/** What one alert lists; a larger cluster says how many more there are. */
const MAX_LISTED = 50;
const MAX_STORED_LINKS = 200;

export interface ReviewRunSummary {
  mode: TrialAbuseMode;
  clusters: number;
  recorded: number;
}

interface ReviewSettings {
  successionDays: number;
  maxClusterSize: number;
  exemptIds: string[];
}

const dateInWords = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function listed(items: string[], separator: string): string {
  const shown = items.slice(0, MAX_LISTED).join(separator);
  const more = items.length - MAX_LISTED;
  return more > 0 ? `${shown}${separator}and ${more} more` : shown;
}

const linkInWords = (link: AccountLink): string =>
  `${link.userIds[0]} and ${link.userIds[1]}: ${link.strength}, ${link.reason}`;

/** The Admin screen shows the description only, so everything is said here. */
function describeCluster(
  cluster: SampleCluster,
  redeemedAt: ReadonlyMap<string, Date>
): string {
  const would = cluster.exemptReasons.length
    ? `nothing would be done, Admin review only (${cluster.exemptReasons.join(', ')})`
    : `would ${cluster.wouldDo}`;
  const accounts = cluster.memberIds.map(
    (id) => `${id} (sample ${dateInWords.format(redeemedAt.get(id))})`
  );
  const sentences = [
    'Linked free samples, record only.',
    `Rule ${cluster.rule}: ${would}.`,
    `Accounts: ${listed(accounts, ', ')}.`,
    `Links: ${listed(cluster.links.map(linkInWords), '; ')}.`,
  ];
  if (cluster.notCounted.length > 0) {
    sentences.push(
      `Seen, not counted: ${listed(cluster.notCounted.map(linkInWords), '; ')}.`
    );
  }
  return sentences.join(' ');
}

function memberIdsOf(additionalData: unknown): string[] {
  const ids = (additionalData as { memberIds?: unknown } | null)?.memberIds;
  return Array.isArray(ids) ? (ids as string[]) : [];
}

const kindOf = (error: unknown): string =>
  error instanceof Error ? error.name : 'unknown';

@Injectable()
export class TrialAbuseWorker {
  private readonly logger = new Logger(TrialAbuseWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly banConfig: UserBanConfigService,
    private readonly resellerProfiles: ResellerProfileStore
  ) {}

  async run(now: Date = new Date()): Promise<ReviewRunSummary> {
    const mode = await this.mode();
    const summary: ReviewRunSummary = { mode, clusters: 0, recorded: 0 };
    if (mode === 'off') return summary;

    const settings = await this.settings();
    const since = new Date(now.getTime() - SAMPLE_REVIEW_WINDOW_DAYS * DAY_MS);
    const redemptions = await this.redemptions(since);
    if (redemptions.length < 2) return summary;

    const facts = await this.facts(
      redemptions.map((row) => row.userId),
      settings.exemptIds,
      now
    );
    const clusters = findSampleClusters(redemptions, facts, settings);
    summary.clusters = clusters.length;
    summary.recorded = await this.record(clusters, redemptions, since);
    if (summary.recorded > 0) {
      this.logger.log(`free sample review recorded ${summary.recorded}`);
    }
    return summary;
  }

  /** Off when the row is missing, holds anything else, or cannot be read. */
  private async mode(): Promise<TrialAbuseMode> {
    try {
      const row = await this.prisma.systemConfig.findUnique({
        where: { key: TRIAL_ABUSE_SETTINGS.mode.key },
        select: { value: true },
      });
      return trialAbuseModeOf(row?.value);
    } catch (error) {
      this.logger.warn(
        `the sample review mode cannot be read (${kindOf(error)}); it stays off`
      );
      return 'off';
    }
  }

  private async settings(): Promise<ReviewSettings> {
    const { successionDays, maxClusterSize } = TRIAL_ABUSE_SETTINGS;
    const rows = await this.prisma.systemConfig.findMany({
      where: {
        key: {
          in: [successionDays.key, maxClusterSize.key, EXEMPT_IDS_KEY],
        },
      },
      select: { key: true, value: true },
    });
    const valueOf = (key: string): string | undefined =>
      rows.find((row) => row.key === key)?.value;
    return {
      successionDays: wholeNumberOf(
        valueOf(successionDays.key),
        successionDays
      ),
      maxClusterSize: wholeNumberOf(
        valueOf(maxClusterSize.key),
        maxClusterSize
      ),
      exemptIds: idListOf(valueOf(EXEMPT_IDS_KEY)),
    };
  }

  private async redemptions(since: Date): Promise<SampleRedemption[]> {
    const codes = await this.prisma.sampleCode.findMany({
      where: { redeemedByUserId: { not: null }, redeemedAt: { gte: since } },
      select: {
        redeemedByUserId: true,
        redeemedAt: true,
        redeemerDeviceHash: true,
        redeemerFpHash: true,
        redeemerOsFamily: true,
        redeemerIpHash: true,
        redeemerIpPrefixHash: true,
      },
      orderBy: { redeemedAt: 'asc' },
    });
    const grants = await this.prisma.trialGrant.findMany({
      where: {
        userId: { in: codes.map((code) => code.redeemedByUserId!) },
        path: 'sample_code',
      },
      select: { userId: true, endsAt: true },
    });
    const endsAt = new Map(grants.map((grant) => [grant.userId, grant.endsAt]));
    return codes.map((code) => ({
      userId: code.redeemedByUserId!,
      redeemedAt: code.redeemedAt!,
      endsAt: endsAt.get(code.redeemedByUserId!) ?? null,
      deviceHash: code.redeemerDeviceHash,
      traitHash: code.redeemerFpHash,
      osFamily: code.redeemerOsFamily,
      ipHash: code.redeemerIpHash,
      ipPrefixHash: code.redeemerIpPrefixHash,
    }));
  }

  private async facts(
    userIds: string[],
    exemptIds: string[],
    now: Date
  ): Promise<Map<string, AccountFacts>> {
    const theirs = { userId: { in: userIds } };
    const [users, subscriptions, payments, affiliates, resellers, allowed] =
      await Promise.all([
        this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, role: true, isAffiliate: true },
        }),
        this.prisma.subscription.findMany({
          where: theirs,
          select: { userId: true },
        }),
        this.prisma.payment.findMany({
          where: { ...theirs, status: { in: PAID_STATUSES } },
          select: { userId: true },
        }),
        this.prisma.affiliateProfile.findMany({
          where: theirs,
          select: { userId: true },
        }),
        this.resellerProfiles.userIdsAmong(this.prisma, userIds),
        this.banConfig.allowlistedUserIds(now),
      ]);
    const paying = new Set(
      [...subscriptions, ...payments].map((row) => row.userId)
    );
    const affiliate = new Set(affiliates.map((row) => row.userId));
    const exempt = new Set(exemptIds);
    return new Map(
      users.map((user) => [
        user.id,
        {
          admin: user.role === 'ADMIN',
          affiliate: user.isAffiliate || affiliate.has(user.id),
          reseller: resellers.has(user.id),
          paying: paying.has(user.id),
          listed: exempt.has(user.id) || allowed.has(user.id),
        },
      ])
    );
  }

  /** One alert for each cluster that holds an account no earlier alert put with the others. */
  private async record(
    clusters: SampleCluster[],
    redemptions: SampleRedemption[],
    since: Date
  ): Promise<number> {
    if (clusters.length === 0) return 0;
    // An older alert names only accounts whose sample has left the window.
    const earlier = await this.prisma.fraudAlert.findMany({
      where: { pattern: SAMPLE_CLUSTER_PATTERN, createdAt: { gte: since } },
      select: { additionalData: true },
    });
    const reported = earlier.map(
      (alert) => new Set(memberIdsOf(alert.additionalData))
    );
    const redeemedAt = new Map(
      redemptions.map((row) => [row.userId, row.redeemedAt])
    );

    let recorded = 0;
    for (const cluster of clusters) {
      const known = reported.some((members) =>
        cluster.memberIds.every((id) => members.has(id))
      );
      if (known) continue;
      await this.prisma.fraudAlert.create({
        data: {
          userId: cluster.memberIds[cluster.memberIds.length - 1]!,
          pattern: SAMPLE_CLUSTER_PATTERN,
          severity: cluster.memberIds.length > 2 ? 'HIGH' : 'MEDIUM',
          description: describeCluster(cluster, redeemedAt),
          additionalData: {
            rule: cluster.rule,
            wouldDo: cluster.wouldDo,
            memberIds: cluster.memberIds,
            links: cluster.links.slice(0, MAX_STORED_LINKS),
            notCounted: cluster.notCounted.slice(0, MAX_STORED_LINKS),
            exemptReasons: cluster.exemptReasons,
          } as unknown as Prisma.InputJsonValue,
        },
      });
      recorded += 1;
    }
    return recorded;
  }
}
