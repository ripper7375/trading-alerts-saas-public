/**
 * The contract between the signal emitters and the detection engine (design v1.2 §8.1, §14.2):
 * the stream, the outcome a stored signal records, and the mode a rule family runs in.
 */

import type { UbMode } from './modes';

/** The Redis stream the emitters write and the engine reads. */
export const UB_SIGNAL_STREAM = 'ub:sig';

/** The stream is trimmed to about this many entries. */
export const UB_SIGNAL_STREAM_MAXLEN = 200_000;

/** The field of a stream entry that holds the envelope's JSON. */
export const UB_SIGNAL_FIELD = 'e';

/** The consumer group of the engine. */
export const UB_SIGNAL_GROUP = 'ub-engine';

/** What a score said when a signal was stored. `would_ban` changes nothing by itself. */
export const UB_VERDICTS = ['none', 'watch', 'would_ban'] as const;

export type UbVerdict = (typeof UB_VERDICTS)[number];

/** Kept in a stored signal's `evidence`. */
export interface UbSignalOutcome {
  readonly verdict: UbVerdict;
  /** The decayed score of the account at that moment; 0 for a signal charged to nobody. */
  readonly score: number;
  readonly distinctRoutes?: number;
  /** Different values of this rule from the account in its window. */
  readonly distinctValues?: number;
  /** Different fields this value of the rule arrived in, from the account in its window. */
  readonly distinctFields?: number;
  /**
   * Tries of this rule from the account in its window, when the record was made; for refused
   * objects, the different ones of one kind.
   */
  readonly attempts?: number;
}

/**
 * The mode a family runs in. A global `off` is off for every family; otherwise a family override
 * that is not `inherit` wins.
 */
export function effectiveUbMode(
  mode: UbMode,
  familyMode: UbMode | 'inherit'
): UbMode {
  if (mode === 'off') return 'off';
  return familyMode === 'inherit' ? mode : familyMode;
}
