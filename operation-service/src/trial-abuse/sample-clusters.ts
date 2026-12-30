/**
 * Orders T2a and T2c: groups free-sample accounts that belong together and says what each rule
 * would do. Pure: the caller reads the rows and records the findings. Nothing here acts on an
 * account; `sample-actions.ts` decides what may be done.
 */

const DAY_MS = 86_400_000;

/** The reasons an automatic action rests on, as the finding words them. */
export const SAME_DEVICE = 'same device';
export const SAME_TRAITS_AND_NETWORK =
  'same device characteristics and network';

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
  minBanClusterSize: number;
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
  /** null: the accounts belong together, but no rule names what to do. */
  rule: 'UB-TRIAL-002' | 'UB-TRIAL-003' | null;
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
    return { strength: 'strong', reason: SAME_DEVICE, counted: true };
  }
  const sameAddress = same(older.ipHash, newer.ipHash);
  if (
    same(older.traitHash, newer.traitHash) &&
    same(older.osFamily, newer.osFamily)
  ) {
    if (sameAddress || same(older.ipPrefixHash, newer.ipPrefixHash)) {
      return {
        strength: 'strong',
        reason: SAME_TRAITS_AND_NETWORK,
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

export function exemptReasonsOf(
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

/**
 * The accounts joined to each other by links of these reasons alone, each group oldest first.
 * An account no such link reaches is in no group.
 */
export function groupsJoinedBy(
  memberIds: readonly string[],
  links: readonly AccountLink[],
  reasons: readonly string[]
): string[][] {
  const parents = new Map<string, string>();
  const rootOf = (id: string): string => {
    let root = id;
    while (parents.has(root)) root = parents.get(root)!;
    return root;
  };
  for (const link of links) {
    if (!reasons.includes(link.reason)) continue;
    const a = rootOf(link.userIds[0]);
    const b = rootOf(link.userIds[1]);
    if (a !== b) parents.set(b, a);
  }
  const groups = new Map<string, string[]>();
  for (const id of memberIds) {
    const root = rootOf(id);
    groups.set(root, [...(groups.get(root) ?? []), id]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/**
 * What the thresholds reach: the samples to end (the newer accounts of each strongly joined
 * group) and the accounts to ban (only of a large enough group under the stricter rule).
 */
export function reachOf(
  memberIds: readonly string[],
  links: readonly AccountLink[],
  minBanClusterSize: number
): { end: string[]; banGroups: string[][] } {
  const strong = [SAME_DEVICE, SAME_TRAITS_AND_NETWORK];
  return {
    end: groupsJoinedBy(memberIds, links, strong).flatMap((g) => g.slice(1)),
    banGroups: groupsJoinedBy(memberIds, links, [SAME_DEVICE]).filter(
      (group) => group.length >= minBanClusterSize
    ),
  };
}

function judge(
  memberIds: string[],
  links: AccountLink[],
  exempt: boolean,
  minBanClusterSize: number
): Pick<SampleCluster, 'rule' | 'wouldDo'> {
  const { end, banGroups } = reachOf(memberIds, links, minBanClusterSize);
  const banned = banGroups.flatMap((group) => group.slice(1));
  const rule = banned.length
    ? 'UB-TRIAL-003'
    : end.length && memberIds.length === 2
      ? 'UB-TRIAL-002'
      : null;
  if (exempt) return { rule, wouldDo: 'nothing: Admin review only' };
  if (banned.length) {
    const onlyEnded = end.filter((id) => !banned.includes(id));
    const also = onlyEnded.length
      ? `, end the sample of ${onlyEnded.join(', ')}`
      : '';
    return {
      rule,
      wouldDo: `end the samples of and ban accounts ${banned.join(', ')}${also}`,
    };
  }
  if (!end.length) return { rule, wouldDo: 'nothing: Admin decides' };
  if (memberIds.length === 2) {
    return { rule, wouldDo: `end the newer sample (account ${end[0]})` };
  }
  return {
    rule,
    wouldDo: `end the newer samples (accounts ${end.join(', ')}); Admin decides a ban`,
  };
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
      const links = counted.filter(touches);
      return {
        memberIds,
        links,
        notCounted: notCounted.filter(touches),
        ...judge(
          memberIds,
          links,
          exemptReasons.length > 0,
          options.minBanClusterSize
        ),
        exemptReasons,
      };
    });
}
