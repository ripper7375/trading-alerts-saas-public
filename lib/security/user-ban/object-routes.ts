/**
 * The user API routes that take an object id, and the kind of object each one names (order
 * UB-6c2). A report names one of these routes, never the address that was typed. A test compares
 * the list with `app/api`, so a new route with an id in its path is added here, or listed in that
 * test with the reason it is not. No imports.
 */

export const OBJECT_ROUTES = {
  '/api/alerts/[id]': 'alert',
  // The id is in the body: the drawing an alert is attached to.
  '/api/alerts/line': 'drawing',
  '/api/alerts/line/[id]': 'line-alert',
  // The AI analyst's question routes: the thread is named in the body.
  '/api/chat/message': 'chat-thread',
  '/api/chat/threads/[id]': 'chat-thread',
  '/api/drawings/[id]': 'drawing',
  '/api/intake': 'chat-thread',
  '/api/intake/instant': 'chat-thread',
  '/api/invoices/[id]/receipt': 'invoice',
  '/api/notifications/[id]': 'notification',
  '/api/notifications/[id]/read': 'notification',
  '/api/payments/dlocal/[paymentId]': 'card-payment',
  '/api/payments/transfer/orders/[reference]': 'transfer-order',
  '/api/payments/transfer/orders/[reference]/slip': 'transfer-order',
  '/api/remittance/agent/orders/[reference]/[action]': 'remittance-order',
  '/api/remittance/agent/orders/[reference]/proof-url': 'remittance-order',
  '/api/remittance/orders/[reference]': 'remittance-order',
  '/api/remittance/orders/[reference]/late-proof': 'remittance-order',
  '/api/remittance/orders/[reference]/proof': 'remittance-order',
  '/api/remittance/orders/[reference]/proof-upload-url': 'remittance-order',
  '/api/reseller/problem-cases/[caseId]/appeal': 'problem-case',
  '/api/reseller/problem-cases/[caseId]/reopen': 'problem-case',
  '/api/reseller/problem-cases/[caseId]/slip': 'problem-case',
  '/api/reseller/reviews/[reviewId]/reply': 'review',
  '/api/reseller/reviews/[reviewId]/report': 'review',
  '/api/reseller/samples/[id]': 'sample-code',
  '/api/reseller/videos/[videoId]/bonus-claim': 'video',
  '/api/reseller/videos/[videoId]/bonus-claim/upload-url': 'video',
  '/api/user/security-alerts/[id]/read': 'security-alert',
  '/api/user/sessions/[id]': 'session',
  '/api/wise/recipients/[id]/revalidate': 'payout-recipient',
} as const;

export type ObjectRoute = keyof typeof OBJECT_ROUTES;
