/**
 * The score arithmetic of the detection engine (design v1.2 §8.4). Pure: the caller supplies the
 * account's recent events and the time.
 */

import {
  DEFAULT_SEVERITY_POINTS,
  familyOfRule,
  type UbRuleId,
  type UbSeverity,
  type UbVerdict,
} from '@trading-alerts/types/user-ban';

export const SCORE_WINDOW_MS = 48 * 3_600_000;
export const CAP_WINDOW_MS = 24 * 3_600_000;
const CAP_MULTIPLE = 3;

/** The window and steps of UB-AUTHZ-001 (design v1.2 §8.3). */
export const ROUTE_WINDOW_MS = 10 * 60_000;
const HIGH_ROUTES = 3;
const CRITICAL_ROUTES = 8;

/** The window in which different values of one rule are counted (design v1.2 §8.3). */
export const VALUE_WINDOW_MS = 10 * 60_000;
const VALUE_STEPS: Partial<
  Record<UbRuleId, { values: number; severity: UbSeverity }>
> = {
  'UB-INJ-001': { values: 3, severity: 'CRITICAL' },
  'UB-INJ-003': { values: 5, severity: 'HIGH' },
  'UB-UPL-001': { values: 3, severity: 'CRITICAL' },
};

/** Whether the rule rises with the number of different values. */
export function countsValues(ruleId: UbRuleId): boolean {
  return ruleId in VALUE_STEPS;
}

/** The severity of a rule that counts values. */
export function valueSeverity(
  ruleId: UbRuleId,
  distinctValues: number,
  baseSeverity: UbSeverity
): UbSeverity {
  const step = VALUE_STEPS[ruleId];
  return step && distinctValues >= step.values ? step.severity : baseSeverity;
}

/** The window and step of the rules that count the fields one value was sent in. */
export const FIELD_WINDOW_MS = 10 * 60_000;
const FIELD_STEPS: Partial<
  Record<UbRuleId, { fields: number; severity: UbSeverity }>
> = {
  'UB-INJ-006': { fields: 2, severity: 'CRITICAL' },
};

/** Whether the rule rises with the number of fields one value arrives in. */
export function countsFields(ruleId: UbRuleId): boolean {
  return ruleId in FIELD_STEPS;
}

/** The severity of a rule that counts fields. */
export function fieldSeverity(
  ruleId: UbRuleId,
  distinctFields: number,
  baseSeverity: UbSeverity
): UbSeverity {
  const step = FIELD_STEPS[ruleId];
  return step && distinctFields >= step.fields ? step.severity : baseSeverity;
}

/** The window and steps of the rules that count tries (design v1.2 §8.3). */
export const ATTEMPT_WINDOW_MS = 10 * 60_000;
/** The rules with a window of their own. */
const ATTEMPT_WINDOWS: Partial<Record<UbRuleId, number>> = {
  'UB-API-001': 5 * 60_000,
};

const ATTEMPT_STEPS: Partial<
  Record<UbRuleId, readonly { attempts: number; severity: UbSeverity }[]>
> = {
  'UB-AUTH-001': [{ attempts: 8, severity: 'HIGH' }],
  'UB-CODE-001': [
    { attempts: 25, severity: 'MEDIUM' },
    { attempts: 60, severity: 'HIGH' },
  ],
  'UB-UPL-002': [{ attempts: 20, severity: 'MEDIUM' }],
  'UB-API-001': [{ attempts: 60, severity: 'MEDIUM' }],
  'UB-API-002': [{ attempts: 20, severity: 'MEDIUM' }],
};

export function countsAttempts(ruleId: UbRuleId): boolean {
  return ruleId in ATTEMPT_STEPS;
}

/** How long a try of the rule counts. */
export function attemptWindowMs(ruleId: UbRuleId): number {
  return ATTEMPT_WINDOWS[ruleId] ?? ATTEMPT_WINDOW_MS;
}

/** The severity of a rule that counts tries, or null when there is none yet. */
export function attemptSeverity(
  ruleId: UbRuleId,
  attempts: number
): UbSeverity | null {
  const reached = (ATTEMPT_STEPS[ruleId] ?? []).filter(
    (step) => attempts >= step.attempts
  );
  return reached.at(-1)?.severity ?? null;
}

/** The window and step of the rules that record every signal and rise with their number. */
export const REPEAT_WINDOW_MS = 10 * 60_000;
const REPEAT_STEPS: Partial<
  Record<UbRuleId, { signals: number; severity: UbSeverity }>
> = {
  'UB-AUTHZ-003': { signals: 3, severity: 'HIGH' },
};

export function countsRepeats(ruleId: UbRuleId): boolean {
  return ruleId in REPEAT_STEPS;
}

/** The raised severity of a rule that counts its signals, or null below its step. */
export function repeatSeverity(
  ruleId: UbRuleId,
  signals: number
): UbSeverity | null {
  const step = REPEAT_STEPS[ruleId];
  return step && signals >= step.signals ? step.severity : null;
}

/** The window and steps of the rules that count different things of one kind (design v1.2 §8.3). */
export const OBJECT_WINDOW_MS = 5 * 60_000;
const OBJECT_STEPS: Partial<
  Record<UbRuleId, readonly { objects: number; severity: UbSeverity }[]>
> = {
  'UB-AUTHZ-002': [
    { objects: 15, severity: 'HIGH' },
    { objects: 40, severity: 'CRITICAL' },
  ],
  'UB-REC-001': [
    { objects: 12, severity: 'MEDIUM' },
    { objects: 30, severity: 'HIGH' },
  ],
};

export function countsObjects(ruleId: UbRuleId): boolean {
  return ruleId in OBJECT_STEPS;
}

/** The severity of a rule for this many different things of one kind, or null when none yet. */
export function objectSeverity(
  ruleId: UbRuleId,
  objects: number
): UbSeverity | null {
  const reached = (OBJECT_STEPS[ruleId] ?? []).filter(
    (step) => objects >= step.objects
  );
  return reached.at(-1)?.severity ?? null;
}

export interface ScoreEvent {
  id: string;
  ruleId: UbRuleId;
  /** What the event is worth before the cap. */
  points: number;
  /** Epoch milliseconds. */
  at: number;
}

export interface ScoreResult {
  score: number;
  /** What each event added after the cap, by id. */
  awarded: ReadonlyMap<string, number>;
  /** Rule families that added something. */
  families: number;
}

export function computeScore(
  events: readonly ScoreEvent[],
  now: number,
  halfLifeHours: number
): ScoreResult {
  const unique = new Map<string, ScoreEvent>();
  for (const event of events) {
    if (now - event.at > SCORE_WINDOW_MS) continue;
    if (!unique.has(event.id)) unique.set(event.id, event);
  }
  // By time, then by id (ids sort by time).
  const ordered = [...unique.values()].sort(
    (a, b) => a.at - b.at || a.id.localeCompare(b.id)
  );

  const awarded = new Map<string, number>();
  const families = new Set<string>();
  const perRule = new Map<string, ScoreEvent[]>();
  let score = 0;
  for (const event of ordered) {
    const earlier = (perRule.get(event.ruleId) ?? []).filter(
      (other) => event.at - other.at < CAP_WINDOW_MS
    );
    const highest = Math.max(event.points, ...earlier.map((e) => e.points));
    const used = earlier.reduce((sum, e) => sum + (awarded.get(e.id) ?? 0), 0);
    const added = Math.max(
      0,
      Math.min(event.points, CAP_MULTIPLE * highest - used)
    );
    awarded.set(event.id, added);
    perRule.set(event.ruleId, [...earlier, event]);
    if (added > 0) families.add(familyOfRule(event.ruleId));
    const age = Math.max(0, now - event.at);
    score += added * 2 ** (-age / (halfLifeHours * 3_600_000));
  }
  return { score, awarded, families: families.size };
}

/** The severity of UB-AUTHZ-001. */
export function routeSeverity(distinctRoutes: number): UbSeverity {
  if (distinctRoutes >= CRITICAL_ROUTES) return 'CRITICAL';
  return distinctRoutes >= HIGH_ROUTES ? 'HIGH' : 'LOW';
}

/** The points of an event: the rule's configured points apply to its base severity only. */
export function severityPoints(
  severity: UbSeverity,
  baseSeverity: UbSeverity,
  basePoints: number
): number {
  return severity === baseSeverity
    ? basePoints
    : DEFAULT_SEVERITY_POINTS[severity];
}

export interface Thresholds {
  watch: number;
  ban: number;
  familyMin: number;
}

/** The verdict of design v1.2 §8.4. */
export function verdictOf(
  event: { severity: UbSeverity; score: number; families: number },
  thresholds: Thresholds
): UbVerdict {
  if (event.severity === 'CRITICAL') return 'would_ban';
  // Scores are compared as they are shown, in whole points.
  const score = Math.round(event.score);
  if (score >= thresholds.ban && event.families >= thresholds.familyMin) {
    return 'would_ban';
  }
  return score >= thresholds.watch ? 'watch' : 'none';
}
