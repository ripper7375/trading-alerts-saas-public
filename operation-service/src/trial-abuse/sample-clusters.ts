/**
 * Order T2a: groups free-sample accounts that belong together and says what each rule would do.
 * Pure: the caller reads the rows and records the findings. Nothing here acts on an account.
 */

const DAY_MS = 86_400_000;

export interface SampleRedemption {
  userId: string;
  redeemedAt: Date;
  /** When that sample's free period ends, or ended. */
  endsAt: Date | null;
  deviceHash: string | null;
  traitHash: string | null;
  osFamily: string | null;
  ipHash: string | null;
  ipPrefixHash: string | null;
}

export interface AccountFacts {
  admin: boolean;
  affiliate: boolean;
  reseller: boolean;
  paying: boolean;
  /** On an Admin's exempt or allow list. */
  listed: boolean;
}

export interface ClusterOptions {
  successionDays: number;
  maxClusterSize: number;
}

export type LinkStrength = 'strong' | 'medium' | 'weak';

export interface AccountLink {
  /** The two accounts, the earlier redemption first. */
  userIds: [string, string];
  strength: LinkStrength;
  /** What matched, in words. It names no value. */
  reason: string;
}

export type ExemptReason =
  | 'paying account'
  | 'admin account'
  | 'affiliate account'
  | 'reseller account'
  | 'on an exempt list'
  | 'more accounts than the limit'
  | 'account not found';

export interface SampleCluster {
  /** Oldest redemption first. */
  memberIds: string[];
  links: AccountLink[];
  /** Shown to Admin only; these join nothing. */
  notCounted: AccountLink[];
  rule: 'UB-TRIAL-002' | 'UB-TRIAL-003';
  wouldDo: string;
  /** Any reason here leaves the whole cluster to Admin. */
  exemptReasons: ExemptReason[];
}

const FACT_REASONS: readonly [keyof AccountFacts, ExemptReason][] = [
  ['paying', 'paying account'],
  ['admin', 'admin account'],
  ['affiliate', 'affiliate account'],
  ['reseller', 'reseller account'],
  ['listed', 'on an exempt list'],
];

/** True when both are known and equal: two missing values are not a match. */
const same = (a: string | null, b: string | null): boolean =>
  a !== null && a === b;

/** The window test of the follow-on rule. */
function followsOn(
  older: SampleRedemption,
  newer: SampleRedemption,
  days: number
): boolean {
  if (older.endsAt === null) return false;
  const gap = newer.redeemedAt.getTime() - older.endsAt.getTime();
  return gap >= 0 && gap <= days * DAY_MS;
}

interface Match {
  strength: LinkStrength;
  reason: string;
  counted: boolean;
}

function compare(
  older: SampleRedemption,
  newer: SampleRedemption,
  successionDays: number
): Match | null {
  if (same(older.deviceHash, newer.deviceHash)) {
    return { strength: 'strong', reason: 'same device', counted: true };
  }
  const sameAddress = same(older.ipHash, newer.ipHash);
  if (
    same(older.traitHash, newer.traitHash) &&
    same(older.osFamily, newer.osFamily)
  ) {
    if (sameAddress || same(older.ipPrefixHash, newer.ipPrefixHash)) {
      return {
        strength: 'strong',
        reason: 'same device characteristics and network',
        counted: true,
      };
    }
    return followsOn(older, newer, successionDays)
      ? {
          strength: 'medium',
          reason: 'same device characteristics, one sample after the other',
          counted: true,
        }
      : {
          strength: 'medium',
          reason: 'same device characteristics on another network',
          counted: false,
        };
  }
  if (sameAddress && same(older.osFamily, newer.osFamily)) {
    return {
      strength: 'weak',
      reason: 'same IP address and operating system',
      counted: false,
    };
  }
  return null;
}

function exemptReasonsOf(
  memberIds: string[],
  facts: ReadonlyMap<string, AccountFacts>,
  maxClusterSize: number
): ExemptReason[] {
  const reasons = FACT_REASONS.filter(([fact]) =>
    memberIds.some((id) => facts.get(id)?.[fact])
  ).map(([, reason]) => reason);
  if (memberIds.length > maxClusterSize) {
    reasons.push('more accounts than the limit');
  }
  if (memberIds.some((id) => !facts.has(id))) reasons.push('account not found');
  return reasons;
}

function wouldDoOf(memberIds: string[], exempt: boolean): string {
  if (exempt) return 'nothing: Admin review only';
  return memberIds.length === 2
    ? `end the newer sample (account ${memberIds[1]})`
    : `ban accounts 2 to ${memberIds.length} and keep the first`;
}

export function findSampleClusters(
  redemptions: readonly SampleRedemption[],
  facts: ReadonlyMap<string, AccountFacts>,
  options: ClusterOptions
): SampleCluster[] {
  const ordered = [...redemptions].sort(
    (a, b) =>
      a.redeemedAt.getTime() - b.redeemedAt.getTime() ||
      a.userId.localeCompare(b.userId)
  );

  // union-find over the accounts the counted links join
  const parents = new Map<string, string>();
  const rootOf = (id: string): string => {
    let root = id;
    while (parents.has(root)) root = parents.get(root)!;
    return root;
  };

  const counted: AccountLink[] = [];
  const notCounted: AccountLink[] = [];
  ordered.forEach((older, i) => {
    for (const newer of ordered.slice(i + 1)) {
      const match = compare(older, newer, options.successionDays);
      if (!match) continue;
      const link: AccountLink = {
        userIds: [older.userId, newer.userId],
        strength: match.strength,
        reason: match.reason,
      };
      if (!match.counted) {
        notCounted.push(link);
        continue;
      }
      counted.push(link);
      const a = rootOf(older.userId);
      const b = rootOf(newer.userId);
      if (a !== b) parents.set(b, a);
    }
  });

  const groups = new Map<string, string[]>();
  for (const { userId } of ordered) {
    const root = rootOf(userId);
    const members = groups.get(root);
    if (members) members.push(userId);
    else groups.set(root, [userId]);
  }

  return [...groups.values()]
    .filter((memberIds) => memberIds.length > 1)
    .map((memberIds) => {
      const members = new Set(memberIds);
      const touches = (link: AccountLink): boolean =>
        link.userIds.some((id) => members.has(id));
      const exemptReasons = exemptReasonsOf(
        memberIds,
        facts,
        options.maxClusterSize
      );
      return {
        memberIds,
        links: counted.filter(touches),
        notCounted: notCounted.filter(touches),
        rule: memberIds.length === 2 ? 'UB-TRIAL-002' : 'UB-TRIAL-003',
        wouldDo: wouldDoOf(memberIds, exemptReasons.length > 0),
        exemptReasons,
      };
    });
}
