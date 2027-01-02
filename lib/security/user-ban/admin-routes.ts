/**
 * The templates of the API routes that report a refused account: those guarded by `requireAdmin()`
 * (or `asAdmin()`, which calls it) and those that check the role themselves and report.
 * A signal names one of these, never the address that was typed. A test compares the list with
 * `app/api`, so a new admin route is added here.
 */

export const ADMIN_API_ROUTES: readonly string[] = [
  '/api/admin/active-indicator',
  '/api/admin/affiliates',
  '/api/admin/affiliates/[id]',
  '/api/admin/affiliates/[id]/distribute-codes',
  '/api/admin/affiliates/[id]/reactivate',
  '/api/admin/affiliates/[id]/suspend',
  '/api/admin/affiliates/reports/code-flows',
  '/api/admin/affiliates/reports/code-inventory',
  '/api/admin/affiliates/reports/commission-owings',
  '/api/admin/affiliates/reports/profit-loss',
  '/api/admin/affiliates/reports/sales-performance',
  '/api/admin/affiliates/view-as',
  '/api/admin/analytics',
  '/api/admin/analytics/affiliates',
  '/api/admin/analytics/executive',
  '/api/admin/analytics/regional',
  '/api/admin/analytics/revenue',
  '/api/admin/analytics/users',
  '/api/admin/api-usage',
  '/api/admin/codes/[code]/cancel',
  '/api/admin/commissions/pay',
  '/api/admin/error-logs',
  '/api/admin/fraud-alerts',
  '/api/admin/fraud-alerts/[id]',
  '/api/admin/fraud-alerts/[id]/end-sample',
  '/api/admin/fraud-alerts/[id]/restore-sample',
  '/api/admin/fraud-alerts/[id]/samples',
  '/api/admin/payout-step-up',
  '/api/admin/private-offers',
  '/api/admin/remittance/agents',
  '/api/admin/remittance/agents/[id]',
  '/api/admin/remittance/agents/[id]/credit-review',
  '/api/admin/remittance/agents/[id]/rail-accounts/[railAccountId]',
  '/api/admin/remittance/agents/[id]/status',
  '/api/admin/remittance/config',
  '/api/admin/remittance/countries/[code]',
  '/api/admin/remittance/orders',
  '/api/admin/remittance/orders/[reference]',
  '/api/admin/remittance/orders/[reference]/proof-url',
  '/api/admin/remittance/orders/[reference]/resolve',
  '/api/admin/remittance/step-up',
  '/api/admin/remittance/topups',
  '/api/admin/remittance/topups/[id]/[action]',
  '/api/admin/remittance/treasury/import',
  '/api/admin/remittance/withdrawals',
  '/api/admin/remittance/withdrawals/[id]/[action]',
  '/api/admin/resellers',
  '/api/admin/resellers/[id]',
  '/api/admin/resellers/[id]/batches',
  '/api/admin/resellers/[id]/codes',
  '/api/admin/resellers/[id]/codes/report-sold',
  '/api/admin/resellers/[id]/contracts',
  '/api/admin/resellers/[id]/contracts/[contractId]/document',
  '/api/admin/resellers/[id]/contracts/[contractId]/draft-docx',
  '/api/admin/resellers/[id]/contracts/[contractId]/serve-notice',
  '/api/admin/resellers/[id]/contracts/[contractId]/terminate-breach',
  '/api/admin/resellers/[id]/payout-details/reveal',
  '/api/admin/resellers/[id]/payout-wallet',
  '/api/admin/resellers/[id]/public-listing',
  '/api/admin/resellers/[id]/settlements',
  '/api/admin/resellers/[id]/videos',
  '/api/admin/resellers/applications',
  '/api/admin/resellers/applications/[id]',
  '/api/admin/resellers/applications/[id]/checklist',
  '/api/admin/resellers/applications/[id]/decide',
  '/api/admin/resellers/applications/[id]/document',
  '/api/admin/resellers/applications/[id]/onboard',
  '/api/admin/resellers/applications/[id]/reveal',
  '/api/admin/resellers/applications/[id]/verify-phone',
  '/api/admin/resellers/bonus-claims/[claimId]',
  '/api/admin/resellers/bonus-claims/[claimId]/retry-ai',
  '/api/admin/resellers/bonus-claims/[claimId]/screenshot',
  '/api/admin/resellers/bonus-claims/batch-decide',
  '/api/admin/resellers/bonus-claims/queue',
  '/api/admin/resellers/code-reports',
  '/api/admin/resellers/code-reports/[reportId]',
  '/api/admin/resellers/codes/[codeId]/release-claim',
  '/api/admin/resellers/codes/[codeId]/revoke',
  '/api/admin/resellers/crypto-ledger',
  '/api/admin/resellers/crypto-ledger/import',
  '/api/admin/resellers/obligations',
  '/api/admin/resellers/payout-batches',
  '/api/admin/resellers/payout-batches/[batchId]',
  '/api/admin/resellers/payout-batches/[batchId]/[action]',
  '/api/admin/resellers/payout-batches/preview',
  '/api/admin/resellers/problem-cases',
  '/api/admin/resellers/problem-cases/[caseId]',
  '/api/admin/resellers/problem-cases/[caseId]/debt-settled',
  '/api/admin/resellers/problem-cases/[caseId]/debt-waived',
  '/api/admin/resellers/problem-cases/[caseId]/slip',
  '/api/admin/resellers/reports/export',
  '/api/admin/resellers/reports/summary',
  '/api/admin/resellers/reviews',
  '/api/admin/resellers/reviews/[reviewId]',
  '/api/admin/resellers/settlements/[settlementId]/confirm',
  '/api/admin/resellers/settlements/[settlementId]/refund',
  '/api/admin/resellers/settlements/[settlementId]/reject',
  '/api/admin/resellers/settlements/[settlementId]/slip',
  '/api/admin/resellers/videos/[videoId]/ad-code/reveal',
  '/api/admin/resellers/videos/[videoId]/bonus-claim',
  '/api/admin/resources',
  '/api/admin/resources/[id]',
  '/api/admin/sample-codes',
  '/api/admin/sample-codes/[id]',
  '/api/admin/sample-codes/[id]/revoke',
  '/api/admin/sample-codes/batches',
  '/api/admin/sample-codes/batches/[id]/export',
  '/api/admin/sample-codes/batches/[id]/revoke-unused',
  '/api/admin/sample-codes/holders',
  '/api/admin/sample-codes/summary',
  '/api/admin/settings/affiliate',
  '/api/admin/settings/reseller',
  '/api/admin/settings/sample-codes',
  '/api/admin/system/jobs/[jobId]/trigger',
  '/api/admin/system/outbox/retry',
  '/api/admin/system/terminals',
  '/api/admin/transfers',
  '/api/admin/transfers/[id]/approve',
  '/api/admin/transfers/[id]/refund',
  '/api/admin/transfers/[id]/reject',
  '/api/admin/transfers/[id]/slip',
  '/api/admin/transfers/export',
  '/api/admin/tutorials',
  '/api/admin/tutorials/[id]',
  '/api/admin/user-ban/blocklist',
  '/api/admin/user-ban/blocklist/[id]/remove',
  '/api/admin/user-ban/cases',
  '/api/admin/user-ban/cases/[ref]',
  '/api/admin/user-ban/cases/[ref]/billing-pause',
  '/api/admin/user-ban/cases/[ref]/billing-resume',
  '/api/admin/user-ban/cases/[ref]/block-candidates',
  '/api/admin/user-ban/cases/[ref]/cancel-termination',
  '/api/admin/user-ban/cases/[ref]/keep-suspended',
  '/api/admin/user-ban/cases/[ref]/note',
  '/api/admin/user-ban/cases/[ref]/resync',
  '/api/admin/user-ban/cases/[ref]/seen',
  '/api/admin/user-ban/cases/[ref]/terminate',
  '/api/admin/user-ban/cases/[ref]/unban',
  '/api/admin/user-ban/cases/[ref]/undo-terminate',
  '/api/admin/user-ban/kill-switch',
  '/api/admin/user-ban/manual-ban',
  '/api/admin/user-ban/settings',
  '/api/admin/user-ban/signups',
  '/api/admin/user-ban/signups/[ref]/allow',
  '/api/admin/user-ban/step-up',
  '/api/admin/user-ban/summary',
  '/api/admin/user-ban/watchlist',
  '/api/admin/user-ban/watchlist/[userId]/review',
  '/api/admin/users',
  '/api/admin/users/view-as',
  '/api/disbursement/affiliates/[affiliateId]',
  '/api/disbursement/affiliates/payable',
  '/api/disbursement/batches',
  '/api/disbursement/batches/[batchId]',
  '/api/disbursement/batches/[batchId]/execute',
  '/api/disbursement/batches/preview',
  '/api/disbursement/riseworks/accounts',
  '/api/disbursement/riseworks/sync',
  '/api/disbursement/settings',
  '/api/wise/recipients',
];

const isDynamic = (segment: string): boolean => segment.startsWith('[');

/** Segments of each template, fixed segments before dynamic ones, so the closest one matches. */
const TEMPLATES = ADMIN_API_ROUTES.map((template) => ({
  template,
  segments: template.split('/'),
})).sort((a, b) => {
  for (let i = 0; i < Math.min(a.segments.length, b.segments.length); i += 1) {
    const difference =
      Number(isDynamic(a.segments[i]!)) - Number(isDynamic(b.segments[i]!));
    if (difference !== 0) return difference;
  }
  return 0;
});

/** The template of the path of a request, or null when it is no listed admin route. */
export function adminRouteTemplate(pathname: string): string | null {
  let decoded: string[];
  try {
    const trimmed =
      pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
    decoded = trimmed.split('/').map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }
  const found = TEMPLATES.find(
    ({ segments }) =>
      segments.length === decoded.length &&
      segments.every((segment, i) =>
        isDynamic(segment) ? decoded[i] !== '' : segment === decoded[i]
      )
  );
  return found?.template ?? null;
}
