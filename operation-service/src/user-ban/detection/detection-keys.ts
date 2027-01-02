/**
 * The Redis keys the engine counts an account under, named in one place so that a review that
 * marks signals a false positive (order UB-7d1) can remove what they counted towards.
 */

import type { UbRuleId } from '@trading-alerts/types/user-ban';

import {
  countsAttempts,
  countsFields,
  countsObjects,
  countsRepeats,
  countsValues,
} from './score';

/** The rule that counts the different routes an account was refused. */
export const ROUTE_RULE = 'UB-AUTHZ-001';

export const scoreKey = (userId: string): string => `ub:score:${userId}`;

export const triesKey = (ruleId: string, userId: string): string =>
  `ub:tries:${ruleId}:${userId}`;

export const objectsKey = (kind: string, userId: string): string =>
  `ub:objects:${kind}:${userId}`;

export const repeatsKey = (ruleId: string, userId: string): string =>
  `ub:repeats:${ruleId}:${userId}`;

export const routesKey = (userId: string): string => `ub:authz:${userId}`;

export const valuesKey = (ruleId: string, userId: string): string =>
  `ub:values:${ruleId}:${userId}`;

export const fieldsKey = (
  ruleId: string,
  userId: string,
  value: string
): string => `ub:fields:${ruleId}:${userId}:${value}`;

/** What a stored signal says about the counters it was counted in. */
export interface CountedSignal {
  ruleId: string;
  evidence: unknown;
}

/** The account's score and every counter those stored signals were counted in. */
export function countingKeysOf(
  userId: string,
  signals: CountedSignal[]
): string[] {
  const keys = new Set([scoreKey(userId)]);
  for (const { ruleId, evidence } of signals) {
    const rule = ruleId as UbRuleId;
    const { field, valueSha256 } = (evidence ?? {}) as {
      field?: unknown;
      valueSha256?: unknown;
    };
    const kind = typeof field === 'string' ? field : null;
    const value = typeof valueSha256 === 'string' ? valueSha256 : null;

    if (countsAttempts(rule)) keys.add(triesKey(rule, userId));
    if (countsObjects(rule) && kind) keys.add(objectsKey(kind, userId));
    if (countsRepeats(rule)) keys.add(repeatsKey(rule, userId));
    if (rule === ROUTE_RULE) keys.add(routesKey(userId));
    if (value && countsValues(rule)) keys.add(valuesKey(rule, userId));
    if (value && kind && countsFields(rule)) {
      keys.add(fieldsKey(rule, userId, value));
    }
  }
  return [...keys];
}
