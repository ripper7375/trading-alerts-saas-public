/**
 * Rule catalog v1 (design v1.2 §8.3): ids, families, default severity and points, and how a signal
 * of the rule may be charged to a user. This is metadata only. The matchers, windows and counters
 * live in the engine and the emitters (UB-6); the escalations below are the design's wording of
 * when a rule's severity rises, kept here so the admin console and the engine read one table.
 *
 * "Families" are the first token after `UB-`. The default points come from the severity
 * (`DEFAULT_SEVERITY_POINTS`) and can be overridden per rule in `SystemConfig`.
 */

import { DEFAULT_SEVERITY_POINTS, type UbSeverity } from './severity';

export const UB_FAMILIES = [
  'INJ',
  'AUTH',
  'AUTHZ',
  'API',
  'REC',
  'HP',
  'UPL',
  'CODE',
] as const;

export type UbFamily = (typeof UB_FAMILIES)[number];

/**
 * How a signal of the rule may be charged to a user:
 * - `gated`: only when the whole attribution gate holds (design §8.2); otherwise it is anonymous.
 * - `tool_marker`: attributable without the same-origin test (§8.2 rule 7, UB-INJ-007).
 * - `anonymous_only`: never charged to a user; it marks the request and raises device reputation.
 */
export type UbAttribution = 'gated' | 'tool_marker' | 'anonymous_only';

export interface UbRuleEscalation {
  /** The design's condition, in words. The engine owns the counters. */
  readonly when: string;
  readonly severity: UbSeverity;
}

export interface UbRuleDefinition {
  readonly id: string;
  readonly family: UbFamily;
  readonly title: string;
  /** Severity of a single event; escalations may raise it. */
  readonly severity: UbSeverity;
  /** Default points of a single event (from the severity table). */
  readonly points: number;
  readonly attribution: UbAttribution;
  /** False for counters and watchlist-only rules that never add to a user's score. */
  readonly scored: boolean;
  /** True when the design says "capped": the rule cannot ban a user alone. */
  readonly cappedOnly: boolean;
  readonly escalations: readonly UbRuleEscalation[];
}

interface RuleSpec {
  readonly id: string;
  readonly title: string;
  readonly severity: UbSeverity;
  readonly attribution?: UbAttribution;
  readonly scored?: boolean;
  readonly cappedOnly?: boolean;
  readonly escalations?: readonly UbRuleEscalation[];
}

function familyOf(id: string): UbFamily {
  const family = id.split('-')[1];
  if (!(UB_FAMILIES as readonly string[]).includes(family ?? '')) {
    throw new Error(`Unknown user-ban family in rule id ${id}`);
  }
  return family as UbFamily;
}

function rule<const Id extends string>(
  spec: RuleSpec & { readonly id: Id }
): UbRuleDefinition & { readonly id: Id } {
  return {
    id: spec.id,
    family: familyOf(spec.id),
    title: spec.title,
    severity: spec.severity,
    points: DEFAULT_SEVERITY_POINTS[spec.severity],
    attribution: spec.attribution ?? 'gated',
    scored: spec.scored ?? true,
    cappedOnly: spec.cappedOnly ?? false,
    escalations: spec.escalations ?? [],
  };
}

export const UB_RULES = [
  // INJ — payload signatures (exploit-grade only; a plain quote or `--` never matches).
  rule({
    id: 'UB-INJ-001',
    title: 'SQL-injection exploit syntax',
    severity: 'HIGH',
    escalations: [
      {
        when: '3 or more distinct payload shapes in 10 min (tool-like)',
        severity: 'CRITICAL',
      },
    ],
  }),
  rule({
    id: 'UB-INJ-002',
    title: 'Operator-object injection where a scalar is expected',
    severity: 'HIGH',
  }),
  rule({
    id: 'UB-INJ-003',
    title: 'Script or HTML-event payload',
    severity: 'MEDIUM',
    escalations: [{ when: '5 or more distinct in 10 min', severity: 'HIGH' }],
  }),
  rule({
    id: 'UB-INJ-004',
    title: 'Template, command or expression injection',
    severity: 'HIGH',
  }),
  rule({
    id: 'UB-INJ-005',
    title: 'Path traversal or file inclusion',
    severity: 'HIGH',
  }),
  rule({
    id: 'UB-INJ-006',
    title: 'SSRF target in a URL-typed field',
    severity: 'HIGH',
    escalations: [
      {
        when: 'the same value tried in 2 or more fields',
        severity: 'CRITICAL',
      },
    ],
  }),
  rule({
    id: 'UB-INJ-007',
    title: 'Known exploit-tool marker',
    severity: 'HIGH',
    attribution: 'tool_marker',
  }),

  // AUTH — credentials and sessions.
  rule({
    id: 'UB-AUTH-001',
    title: 'Step-up, 2FA or password-change guessing from a live session',
    severity: 'HIGH',
  }),
  rule({
    id: 'UB-AUTH-002',
    title: 'Replay of a single-use credential',
    severity: 'HIGH',
  }),
  rule({
    id: 'UB-AUTH-003',
    title:
      'Requests with a revoked or banned credential after the first refusal',
    severity: 'INFO',
    scored: false,
  }),

  // AUTHZ — authorization.
  rule({
    id: 'UB-AUTHZ-001',
    title: 'Privileged-route probing by a non-admin session',
    severity: 'LOW', // one route; the escalations below count distinct routes
    escalations: [
      { when: '3 or more distinct admin routes in 10 min', severity: 'HIGH' },
      {
        when: '8 or more distinct admin routes in 10 min',
        severity: 'CRITICAL',
      },
    ],
  }),
  rule({
    id: 'UB-AUTHZ-002',
    title: 'Cross-account object access',
    severity: 'HIGH',
    escalations: [
      {
        when: '40 or more distinct foreign ids in 5 min (base: 15)',
        severity: 'CRITICAL',
      },
    ],
  }),
  rule({
    id: 'UB-AUTHZ-003',
    title: 'Mass assignment of privilege, ownership or money fields',
    severity: 'MEDIUM',
    escalations: [{ when: '3 or more in 10 min', severity: 'HIGH' }],
  }),
  rule({
    id: 'UB-AUTHZ-004',
    title: 'Tier-gate denial',
    severity: 'INFO',
    scored: false,
  }),

  // API — abuse and load.
  rule({
    id: 'UB-API-001',
    title: 'Ignoring throttling (429 after the first)',
    severity: 'MEDIUM',
    cappedOnly: true,
  }),
  rule({
    id: 'UB-API-002',
    title: 'Malformed-payload flood',
    severity: 'MEDIUM',
    cappedOnly: true,
  }),
  rule({
    id: 'UB-API-003',
    title: 'Quota or idempotency tampering on AI and report endpoints',
    severity: 'HIGH',
  }),
  rule({
    id: 'UB-API-004',
    title: 'Realtime misuse',
    severity: 'HIGH',
  }),
  rule({
    id: 'UB-API-005',
    title: 'Automated bulk reads beyond plan',
    severity: 'INFO',
    scored: false,
  }),

  // REC and HP — reconnaissance and decoys.
  rule({
    id: 'UB-REC-001',
    title: 'Route enumeration',
    severity: 'MEDIUM',
    escalations: [
      {
        when: '30 or more distinct non-existent paths in 5 min',
        severity: 'HIGH',
      },
    ],
  }),
  rule({
    id: 'UB-HP-001',
    title: 'Decoy route hit by an authenticated, same-origin, non-GET request',
    severity: 'CRITICAL',
  }),
  rule({
    id: 'UB-HP-002',
    title: 'Canary form field filled',
    severity: 'INFO',
    attribution: 'anonymous_only',
    scored: false,
  }),

  // UPL — uploads.
  rule({
    id: 'UB-UPL-001',
    title: 'Upload content mismatch or hostile content',
    severity: 'HIGH',
    escalations: [{ when: '3 or more', severity: 'CRITICAL' }],
  }),
  rule({
    id: 'UB-UPL-002',
    title: 'Upload flood',
    severity: 'MEDIUM',
    cappedOnly: true,
  }),

  // CODE — code enumeration.
  rule({
    id: 'UB-CODE-001',
    title: 'Invalid affiliate, reseller or promo code redemptions',
    severity: 'MEDIUM',
    escalations: [
      { when: '60 or more in 10 min (base: 25)', severity: 'HIGH' },
    ],
  }),
] as const satisfies readonly UbRuleDefinition[];

export type UbRuleId = (typeof UB_RULES)[number]['id'];

export const UB_RULE_IDS: readonly UbRuleId[] = UB_RULES.map((r) => r.id);

const RULES_BY_ID: ReadonlyMap<string, UbRuleDefinition> = new Map(
  UB_RULES.map((r) => [r.id, r])
);

export function isUbRuleId(value: unknown): value is UbRuleId {
  return typeof value === 'string' && RULES_BY_ID.has(value);
}

export function getUbRule(id: UbRuleId): UbRuleDefinition {
  const found = RULES_BY_ID.get(id);
  if (!found) {
    throw new Error(`Unknown user-ban rule id ${String(id)}`);
  }
  return found;
}

export function familyOfRule(id: UbRuleId): UbFamily {
  return getUbRule(id).family;
}
