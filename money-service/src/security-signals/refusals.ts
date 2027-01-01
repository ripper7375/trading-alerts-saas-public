/**
 * The refusal of this service about an object that is reported (order UB-6d2).
 * money-service takes no dependency on `@trading-alerts/types`, so this is its copy of the words
 * and the kind, held to the web app's by the root contract test.
 */

export const RECIPIENT_REFUSAL = {
  status: 404,
  error: 'Recipient not found',
} as const;

export const RECIPIENT_ROUTES = {
  kind: 'payout-recipient',
  /** Route templates without the version prefix. */
  paths: new Set(['/wise/recipients/:id', '/wise/recipients/:id/revalidate']),
} as const;

/** Whether the answer refused the payout recipient asked for. */
export function isRecipientRefusal(
  route: string,
  status: number,
  error: unknown
): boolean {
  return (
    status === RECIPIENT_REFUSAL.status &&
    error === RECIPIENT_REFUSAL.error &&
    RECIPIENT_ROUTES.paths.has(route.replace(/^\/v1(?=\/)/, ''))
  );
}
