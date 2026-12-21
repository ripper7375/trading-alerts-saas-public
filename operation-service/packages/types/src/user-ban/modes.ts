/**
 * User-ban modes (design v1.2 §8.7). The mode is global, with per-family overrides, and is held in
 * `SystemConfig` as `user_ban.mode`. An absent or unreadable value means `off` (order UB1-4): a
 * deployment that has never written the key emits and enforces nothing.
 */

export const UB_MODES = [
  'off',
  'shadow',
  'enforce_critical',
  'enforce',
] as const;

export type UbMode = (typeof UB_MODES)[number];

/** Absence of the `user_ban.mode` row means this. */
export const DEFAULT_UB_MODE: UbMode = 'off';

export function isUbMode(value: unknown): value is UbMode {
  return (
    typeof value === 'string' && (UB_MODES as readonly string[]).includes(value)
  );
}

/** Reads a stored mode; anything that is not a known mode is `off` (fail safe: no enforcement). */
export function parseUbMode(value: unknown): UbMode {
  return isUbMode(value) ? value : DEFAULT_UB_MODE;
}

/** `shadow` runs everything and records "would ban" cases, but nothing is enforced. */
export function modeRunsDetection(mode: UbMode): boolean {
  return mode !== 'off';
}

/** CRITICAL rules ban in `enforce_critical` and `enforce`. */
export function modeEnforcesCritical(mode: UbMode): boolean {
  return mode === 'enforce_critical' || mode === 'enforce';
}

/** Score-based bans happen only in `enforce`. */
export function modeEnforcesScore(mode: UbMode): boolean {
  return mode === 'enforce';
}
