/**
 * `TH_TRANSFER_ENABLED` (WP-B1): the switch for the Thai no-card trial and the
 * bank transfer. Off unless the value is exactly `true`.
 *
 * Monolith only. The money-service job that returns an expired no-card trial
 * to FREE does not read it: turning the flag off must never leave a trial
 * running for ever.
 *
 * @module lib/trial/th-transfer-flag
 */

export function isThTransferEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env['TH_TRANSFER_ENABLED'] === 'true';
}
