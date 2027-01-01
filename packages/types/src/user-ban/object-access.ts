/**
 * How the services behind the web app word a refusal that is about the object asked for (rule
 * UB-AUTHZ-002, order UB-6c2), by the web route that forwards to them. The web app matches on
 * these words, and a spec of operation-service checks that it really answers them. A refusal about
 * a plan shares status 403 and is not here.
 */

export interface UbObjectRefusal {
  readonly status: 403 | 404;
  /** `error` of the answer's body, when it tells the refusal apart. */
  readonly error?: string;
  /** `message` of the answer's body, when it tells the refusal apart. */
  readonly message?: string;
}

const NOT_YOURS: UbObjectRefusal = {
  status: 403,
  error: 'Forbidden',
  message: 'Forbidden Exception',
};
const NOT_FOUND: UbObjectRefusal = {
  status: 404,
  error: 'Not found',
  message: 'Not Found Exception',
};
const NO_NOTIFICATION: UbObjectRefusal = {
  status: 404,
  message: 'Notification not found',
};
const notYourNotification = (verb: string): UbObjectRefusal => ({
  status: 403,
  message: `You do not have permission to ${verb} this notification`,
});

export const UB_OBJECT_REFUSALS = {
  '/api/alerts/[id]': [NOT_YOURS, { status: 404, error: 'Alert not found' }],
  '/api/alerts/line': [NOT_YOURS, { status: 404, error: 'Drawing not found' }],
  '/api/alerts/line/[id]': [NOT_YOURS, NOT_FOUND],
  '/api/drawings/[id]': [NOT_YOURS, NOT_FOUND],
  '/api/notifications/[id]': [
    NO_NOTIFICATION,
    notYourNotification('access'),
    notYourNotification('delete'),
  ],
  '/api/notifications/[id]/read': [
    NO_NOTIFICATION,
    notYourNotification('update'),
  ],
  '/api/user/security-alerts/[id]/read': [
    { status: 404, message: 'Security alert not found' },
  ],
  '/api/user/sessions/[id]': [
    { status: 404, message: 'Session not found or already revoked' },
  ],
  // money-service
  '/api/wise/recipients/[id]/revalidate': [
    { status: 404, error: 'Recipient not found' },
  ],
} as const satisfies Record<string, readonly UbObjectRefusal[]>;
