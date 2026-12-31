/**
 * The scoring of a sign-up against the block list (design §12.3). Pure: it compares hashes it is
 * given and reads nothing.
 *
 * One terminated case contributes one bundle of entries. Each bundle is scored on its own and the
 * highest decides, so matches from two different people never add up.
 */

import { UB_SIGNUP_WEIGHT_KEYS } from './config';

/** The kinds a row of the block list can have. */
export const BLOCKED_IDENTITY_KINDS = [
  'DEVICE_ID',
  'DEVICE_FP',
  'IP',
  'IP_PREFIX',
  'EMAIL',
  'OAUTH_SUBJECT',
] as const;

export type BlockedIdentityKind = (typeof BLOCKED_IDENTITY_KINDS)[number];

/** The kinds an administrator can tick at Terminate. No address prefix is recorded yet. */
export const TERMINATE_BLOCK_KINDS = [
  'DEVICE_ID',
  'DEVICE_FP',
  'EMAIL',
  'OAUTH_SUBJECT',
  'IP',
] as const;

export type TerminateBlockKind = (typeof TERMINATE_BLOCK_KINDS)[number];

/** What the web app tells operation-service about the browser signing up with an e-mail. */
export const SIGNUP_CONTEXT_HEADERS = {
  deviceCookie: 'x-dt-device',
  digestCookie: 'x-dt-digest',
  ip: 'x-dt-client-ip',
  osFamily: 'x-dt-os',
  browser: 'x-dt-browser',
} as const;

/** The Redis key of the kill switch (design §14.2). While set, no sign-up is refused. */
export const UB_KILL_KEY = 'ub:kill';

export const SIGNUP_GUARD_MODES = ['off', 'shadow', 'enforce'] as const;

export type SignupGuardMode = (typeof SIGNUP_GUARD_MODES)[number];

export type SignupDecision = 'ALLOW' | 'REVIEW' | 'BLOCK';

export type SignupWeights = Readonly<
  Record<(typeof UB_SIGNUP_WEIGHT_KEYS)[number], number>
>;

/** One entry of a bundle. `ASN` has no stored row yet: the design gives it a weight. */
export interface SignupEntry {
  readonly caseId: string;
  readonly kind: BlockedIdentityKind | 'ASN';
  readonly valueHash: string;
  readonly osFamily?: string | null;
  readonly browser?: string | null;
  /** Other active accounts use it too: it counts half. */
  readonly shared: boolean;
  readonly createdAt: Date | null;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
}

/**
 * What a sign-up brings. Each list holds the hashes of one value under every known key, so an entry
 * made before a key rotation still matches.
 */
export interface SignupSignals {
  readonly deviceIdHashes?: readonly string[];
  readonly fingerprintHashes?: readonly string[];
  readonly emailHashes?: readonly string[];
  readonly oauthHashes?: readonly string[];
  readonly ipHashes?: readonly string[];
  readonly ipPrefixHashes?: readonly string[];
  readonly asnHashes?: readonly string[];
  readonly osFamily?: string | null;
  readonly browser?: string | null;
}

export interface SignupScoringRules {
  readonly weights: SignupWeights;
  readonly blockScore: number;
  readonly reviewScore: number;
  readonly now: Date;
}

export interface SignupScore {
  readonly score: number;
  readonly decision: SignupDecision;
  /** The cases that reached review or more, strongest first. */
  readonly caseIds: string[];
}

/** Factors of one group cannot both count: the higher wins. */
type Group = 'cookie' | 'email' | 'oauth' | 'fingerprint' | 'network' | 'asn';

interface Factor {
  readonly group: Group;
  readonly weight: number;
  /** A factor from an address fades over the life of its entry. */
  readonly fades: boolean;
}

/** Null and `other` say nothing about which system it was, so they match nothing. */
function sameKnown(a: string | null | undefined, b: string | null | undefined) {
  return !!a && a !== 'other' && a !== 'unknown' && a === b;
}

function has(hashes: readonly string[] | undefined, value: string): boolean {
  return !!hashes && hashes.includes(value);
}

function factorOf(
  entry: SignupEntry,
  signals: SignupSignals,
  weights: SignupWeights
): Factor | null {
  const factor = (group: Group, weight: number, fades = false): Factor => ({
    group,
    weight,
    fades,
  });
  switch (entry.kind) {
    case 'DEVICE_ID':
      return has(signals.deviceIdHashes, entry.valueHash)
        ? factor('cookie', weights.deviceCookie)
        : null;
    case 'EMAIL':
      return has(signals.emailHashes, entry.valueHash)
        ? factor('email', weights.email)
        : null;
    case 'OAUTH_SUBJECT':
      return has(signals.oauthHashes, entry.valueHash)
        ? factor('oauth', weights.oauthSubject)
        : null;
    case 'DEVICE_FP':
      if (!has(signals.fingerprintHashes, entry.valueHash)) return null;
      return factor(
        'fingerprint',
        sameKnown(entry.osFamily, signals.osFamily)
          ? weights.fingerprintOs
          : weights.fingerprintOnly
      );
    case 'IP':
      if (!has(signals.ipHashes, entry.valueHash)) return null;
      return factor(
        'network',
        sameKnown(entry.osFamily, signals.osFamily) &&
          sameKnown(entry.browser, signals.browser)
          ? weights.ipOsBrowser
          : weights.ip,
        true
      );
    case 'IP_PREFIX':
      return has(signals.ipPrefixHashes, entry.valueHash)
        ? factor('network', weights.ipPrefix, true)
        : null;
    case 'ASN':
      return has(signals.asnHashes, entry.valueHash)
        ? factor('asn', weights.asn, true)
        : null;
    default:
      return null;
  }
}

/** 1 when new, 0 at the end, a straight line between; 1 for an entry with no end. */
function remaining(entry: SignupEntry, now: Date): number {
  if (!entry.expiresAt || !entry.createdAt) return 1;
  const life = entry.expiresAt.getTime() - entry.createdAt.getTime();
  if (life <= 0) return 0;
  const left = entry.expiresAt.getTime() - now.getTime();
  return Math.min(1, Math.max(0, left / life));
}

export function scoreSignup(
  signals: SignupSignals,
  entries: readonly SignupEntry[],
  rules: SignupScoringRules
): SignupScore {
  const { weights, now } = rules;
  const cases = new Map<string, Map<Group, number>>();

  for (const entry of entries) {
    if (entry.revokedAt) continue;
    if (entry.expiresAt && entry.expiresAt.getTime() <= now.getTime()) continue;
    const factor = factorOf(entry, signals, weights);
    if (!factor) continue;
    const value =
      factor.weight *
      (entry.shared ? 0.5 : 1) *
      (factor.fades ? remaining(entry, now) : 1);
    const groups = cases.get(entry.caseId) ?? new Map<Group, number>();
    cases.set(entry.caseId, groups);
    groups.set(factor.group, Math.max(groups.get(factor.group) ?? 0, value));
  }

  const totals = [...cases].map(([caseId, groups]) => ({
    caseId,
    score: Math.round([...groups.values()].reduce((sum, v) => sum + v, 0)),
  }));
  totals.sort((a, b) => b.score - a.score || a.caseId.localeCompare(b.caseId));

  const score = totals[0]?.score ?? 0;
  const decision: SignupDecision =
    score >= rules.blockScore
      ? 'BLOCK'
      : score >= rules.reviewScore
        ? 'REVIEW'
        : 'ALLOW';
  const flagAt = Math.min(rules.reviewScore, rules.blockScore);
  return {
    score,
    decision,
    caseIds: totals.filter((t) => t.score >= flagAt).map((t) => t.caseId),
  };
}
