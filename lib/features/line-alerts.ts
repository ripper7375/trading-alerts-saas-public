/**
 * Line alerts on chart drawings: the top bar's "Add price alert" and "Alerts"
 * buttons, the alerts list, and a trendline's "Extend to the right".
 *
 * Closed unless `NEXT_PUBLIC_LINE_ALERTS_ENABLED` is exactly `true`. Production
 * has no publisher of Redis `prices:*`, so an alert made there would be accepted
 * and never fire. This hides the controls only: the APIs keep working, so
 * opening them is setting the variable and redeploying. The value is read at
 * build time in the browser bundle.
 *
 * @module lib/features/line-alerts
 */
export function isLineAlertsEnabled(): boolean {
  return process.env['NEXT_PUBLIC_LINE_ALERTS_ENABLED'] === 'true';
}
