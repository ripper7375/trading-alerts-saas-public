/**
 * @jest-environment node
 */
/**
 * UB-6c2: every user route that takes an object id reports a refused object request, and answers
 * exactly as it did. The reseller libraries are the real ones, over a stubbed database, so their
 * words are the real ones.
 */

import { createHash } from 'node:crypto';

import { NextRequest } from 'next/server';

const mockEmit = jest.fn();
const mockAfterTasks: Array<() => unknown> = [];
let mockAfterBroken = false;

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (task: () => unknown) => {
    if (mockAfterBroken) throw new Error('outside a request');
    mockAfterTasks.push(task);
  },
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));

const mockDb = {
  user: { findUnique: jest.fn() },
  alert: {
    findUnique: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  },
  drawingAlert: { findUnique: jest.fn(), findMany: jest.fn() },
  drawing: { findUnique: jest.fn(), delete: jest.fn(), update: jest.fn() },
  notification: {
    findUnique: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
  },
  securityAlert: { updateMany: jest.fn(), findFirst: jest.fn() },
  payment: { findFirst: jest.fn() },
  transferOrder: { findUnique: jest.fn() },
  resellerProblemCase: { findFirst: jest.fn() },
  resellerReview: { findFirst: jest.fn() },
  resellerVideoSubmission: { findUnique: jest.fn() },
  resellerBonusEvidenceUpload: { findUnique: jest.fn() },
  sampleCode: { findUnique: jest.fn() },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
};
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  get prisma() {
    return mockDb;
  },
}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  getSession: () => mockSession(),
  requireAuth: () => mockSession(),
  requireAffiliate: () => mockSession(),
  requireAdmin: () => mockSession(),
}));

let mockForwarding = false;
jest.mock('@/lib/operation-service/flags', () => ({
  shouldUseOperationServiceForAlertsCrud: () => mockForwarding,
  shouldUseOperationServiceForDrawings: () => mockForwarding,
  shouldUseOperationServiceForNotifications: () => mockForwarding,
  shouldUseOperationServiceForUserSessions: () => mockForwarding,
}));
const mockForward = jest.fn();
jest.mock('@/lib/operation-service/write-routes', () => {
  class OperationServiceError extends Error {
    constructor(
      public readonly status: number,
      public readonly body: Record<string, unknown>
    ) {
      super('operation-service');
    }
  }
  return {
    OperationServiceError,
    forwardRequestToOperationService: (...a: unknown[]) => mockForward(...a),
  };
});
const mockRevalidate = jest.fn();
jest.mock('@/lib/money-service/routes', () => ({
  getMoneyServiceToken: async () => 'token',
  revalidateWiseRecipient: (...a: unknown[]) => mockRevalidate(...a),
}));
jest.mock('@/lib/email/recipient-locale', () => ({
  syncAccountLocaleFromRequest: async () => undefined,
}));

jest.mock('@/lib/drawing/invalidate', () => ({
  publishAlertsChanged: async () => undefined,
}));
jest.mock('@/lib/billing/plan-terms', () => ({
  getPlanTerms: async () => ({ trialDays: 7, maxAlerts: 5 }),
}));
const mockRevoke = jest.fn();
jest.mock('@/lib/auth/session-tracker', () => ({
  revokeSession: (...a: unknown[]) => mockRevoke(...a),
}));
jest.mock('@/lib/auth/user-active', () => ({
  forgetDeviceSession: () => undefined,
}));
jest.mock('@/lib/admin/user-view-as', () => ({
  VIEW_AS_DENIED_BODY: { error: 'denied' },
  resolveViewAsSubject: async () => ({ kind: 'self', userId: 'user-1' }),
}));
jest.mock('@/lib/billing/dlocal-receipt', () => ({
  buildDlocalReceipt: () => ({ receiptNumber: 'R1' }),
}));
jest.mock('@/lib/billing/transfer-receipt', () => ({
  buildTransferReceipt: () => ({ receiptNumber: 'R1' }),
}));
jest.mock('@/lib/billing/receipt-pdf', () => ({
  renderReceiptPdf: async () => new Uint8Array([1]),
}));
jest.mock('@/lib/dlocal/dlocal-payment.service', () => ({
  getPaymentStatus: async () => ({ status: 'PAID' }),
}));

jest.mock('@/lib/intake/server/access', () => ({
  sessionPort: () => ({
    current: async () => ({ userId: 'user-1', tier: 'PRO' }),
  }),
}));
jest.mock('@/lib/reply/server/flags', () => ({
  isReplyEnabled: () => true,
  allowListSession: (port: unknown) => port,
}));
jest.mock('@/lib/platform/entitlements', () => ({ canUseAiChat: () => true }));
const mockThread = {
  get: jest.fn(),
  rename: jest.fn(),
  remove: jest.fn(),
};
jest.mock('@/lib/platform/chat/threads-store', () => ({
  THREAD_LIST_DEFAULT: 20,
  THREAD_LIST_MAX: 50,
  getThread: (...a: unknown[]) => mockThread.get(...a),
  renameThread: (...a: unknown[]) => mockThread.rename(...a),
  deleteThread: (...a: unknown[]) => mockThread.remove(...a),
  listThreads: jest.fn(),
}));
jest.mock('@/lib/platform/chat/messages-store', () => ({
  listMessages: async () => [],
}));

jest.mock('@/lib/transfer/availability', () => ({
  isTransferAvailable: async () => true,
}));
jest.mock('@/lib/transfer/config', () => ({
  transferConfigFrom: () => ({}),
}));
const mockOrder = { get: jest.fn(), attach: jest.fn() };
jest.mock('@/lib/transfer/orders', () => ({
  getOrderForOwner: (...a: unknown[]) => mockOrder.get(...a),
  attachSlip: (...a: unknown[]) => mockOrder.attach(...a),
}));
jest.mock('@/lib/transfer/order-view', () => ({
  orderView: () => ({ reference: 'DT-1' }),
}));
jest.mock('@/lib/transfer/notify-admin', () => ({
  notifyAdminOfSlip: async () => undefined,
}));
jest.mock('@/lib/security/user-ban/upload-signal', () => ({
  reportUpload: () => undefined,
  reportUploadAttempt: () => undefined,
}));

jest.mock('@/lib/reseller/guard', () => ({
  requireReseller: async () => ({
    session: await mockSession(),
    reseller: { id: 'reseller-1' },
  }),
}));
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: async () => ({
    success: true,
    limit: 10,
    remaining: 9,
    reset: 1,
  }),
}));
let mockReviewsOn = true;
jest.mock('@/lib/reseller/config', () => ({
  ...jest.requireActual('@/lib/reseller/config'),
  isResellerReviewsEnabled: async () => mockReviewsOn,
}));
jest.mock('@/lib/reseller/evidence-gates', () => ({
  isVideoEvidenceEnabled: () => true,
}));
jest.mock('@/lib/reseller/ai-video-review', () => ({
  processBonusAiReview: async () => undefined,
}));

import {
  GET as alertGET,
  PATCH as alertPATCH,
  DELETE as alertDELETE,
} from '@/app/api/alerts/[id]/route';
import {
  PATCH as linePATCH,
  DELETE as lineDELETE,
} from '@/app/api/alerts/line/[id]/route';
import { POST as lineAttachPOST } from '@/app/api/alerts/line/route';
import {
  GET as threadGET,
  PATCH as threadPATCH,
  DELETE as threadDELETE,
} from '@/app/api/chat/threads/[id]/route';
import {
  PATCH as drawingPATCH,
  DELETE as drawingDELETE,
} from '@/app/api/drawings/[id]/route';
import { GET as receiptGET } from '@/app/api/invoices/[id]/receipt/route';
import {
  GET as notificationGET,
  DELETE as notificationDELETE,
} from '@/app/api/notifications/[id]/route';
import { POST as notificationReadPOST } from '@/app/api/notifications/[id]/read/route';
import { GET as paymentGET } from '@/app/api/payments/dlocal/[paymentId]/route';
import { GET as orderGET } from '@/app/api/payments/transfer/orders/[reference]/route';
import { POST as orderSlipPOST } from '@/app/api/payments/transfer/orders/[reference]/slip/route';
import { POST as appealPOST } from '@/app/api/reseller/problem-cases/[caseId]/appeal/route';
import { POST as reopenPOST } from '@/app/api/reseller/problem-cases/[caseId]/reopen/route';
import { POST as caseSlipPOST } from '@/app/api/reseller/problem-cases/[caseId]/slip/route';
import { PUT as replyPUT } from '@/app/api/reseller/reviews/[reviewId]/reply/route';
import { POST as reportPOST } from '@/app/api/reseller/reviews/[reviewId]/report/route';
import { PATCH as samplePATCH } from '@/app/api/reseller/samples/[id]/route';
import { POST as claimPOST } from '@/app/api/reseller/videos/[videoId]/bonus-claim/route';
import { POST as uploadUrlPOST } from '@/app/api/reseller/videos/[videoId]/bonus-claim/upload-url/route';
import { POST as securityAlertPOST } from '@/app/api/user/security-alerts/[id]/read/route';
import { DELETE as sessionDELETE } from '@/app/api/user/sessions/[id]/route';
import { POST as revalidatePOST } from '@/app/api/wise/recipients/[id]/revalidate/route';
import { MoneyServiceError } from '@/lib/money-service/client';
import { OperationServiceError } from '@/lib/operation-service/write-routes';
import { chatErrorBody } from '@/lib/reply/server/errors';
import type { ObjectRoute } from '@/lib/security/user-ban/object-routes';

const ID = 'clx0000000000000000000042';
const OTHER = 'someone-else';
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44,
  0x52,
]);

const digest = (id: string): string =>
  createHash('sha256').update(id).digest('hex');

function call(path: string, method = 'GET', body?: unknown): NextRequest {
  const form = body instanceof FormData;
  return new NextRequest(`https://davintrade.app${path}`, {
    method,
    headers: {
      host: 'davintrade.app',
      'sec-fetch-site': 'same-origin',
      ...(method !== 'GET' && { origin: 'https://davintrade.app' }),
      ...(body !== undefined &&
        !form && { 'content-type': 'application/json' }),
    },
    ...(body !== undefined && { body: form ? body : JSON.stringify(body) }),
  });
}

const at = <K extends string>(key: K, value: string = ID) => ({
  params: Promise.resolve({ [key]: value } as Record<K, string>),
});

const fileForm = (fields: Record<string, string> = {}): FormData => {
  const form = new FormData();
  form.set('file', new File([PNG], 'slip.png', { type: 'image/png' }));
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
};

interface Refusal {
  name: string;
  route: ObjectRoute;
  kind: string;
  call: () => Promise<Response>;
  arrange?: () => void;
  status: number;
  body: unknown;
  /** The id whose digest is reported; the path id unless said. */
  id?: string;
}

const missingCase = {
  error: 'Case not found',
  code: 'NOT_FOUND',
};
const missingReview = { error: 'Review not found', code: 'NOT_FOUND' };
const missingVideo = { error: 'Video not found', code: 'NOT_FOUND' };
const missingThread = chatErrorBody('THREAD_INVALID', { status: 404 });
const forbidden = { error: 'Forbidden', code: 'FORBIDDEN' };
const missingAlert = { error: 'Alert not found', code: 'ALERT_NOT_FOUND' };
const lineForbidden = { success: false, error: 'Forbidden' };
const lineMissing = { success: false, error: 'Not found' };
const noNotification = {
  error: 'Not found',
  message: 'Notification not found',
};
const notYourNotification = (verb: string) => ({
  error: 'Forbidden',
  message: `You do not have permission to ${verb} this notification`,
});

/** Refusals the web app decides itself. */
const LOCAL: Refusal[] = [
  ...(
    [
      ['GET', () => alertGET(call(`/api/alerts/${ID}`), at('id'))],
      [
        'PATCH',
        () => alertPATCH(call(`/api/alerts/${ID}`, 'PATCH', {}), at('id')),
      ],
      [
        'DELETE',
        () => alertDELETE(call(`/api/alerts/${ID}`, 'DELETE'), at('id')),
      ],
    ] as const
  ).flatMap(([method, handler]): Refusal[] => [
    {
      name: `alert ${method}, missing`,
      route: '/api/alerts/[id]',
      kind: 'alert',
      call: handler,
      status: 404,
      body: missingAlert,
    },
    {
      name: `alert ${method}, another account's`,
      route: '/api/alerts/[id]',
      kind: 'alert',
      arrange: () =>
        mockDb.alert.findUnique.mockResolvedValue({ userId: OTHER }),
      call: handler,
      status: 403,
      body: forbidden,
    },
  ]),
  ...(
    [
      [
        'PATCH',
        () => linePATCH(call(`/api/alerts/line/${ID}`, 'PATCH', {}), at('id')),
      ],
      [
        'DELETE',
        () => lineDELETE(call(`/api/alerts/line/${ID}`, 'DELETE'), at('id')),
      ],
    ] as const
  ).flatMap(([method, handler]): Refusal[] => [
    {
      name: `line alert ${method}, missing`,
      route: '/api/alerts/line/[id]',
      kind: 'line-alert',
      call: handler,
      status: 404,
      body: lineMissing,
    },
    {
      name: `line alert ${method}, another account's`,
      route: '/api/alerts/line/[id]',
      kind: 'line-alert',
      arrange: () =>
        mockDb.drawingAlert.findUnique.mockResolvedValue({
          drawing: { userId: OTHER },
        }),
      call: handler,
      status: 403,
      body: lineForbidden,
    },
  ]),
  {
    name: 'line alert on a missing drawing',
    route: '/api/alerts/line',
    kind: 'drawing',
    call: () =>
      lineAttachPOST(
        call('/api/alerts/line', 'POST', { drawingId: ID, targetLevel: 'x' })
      ),
    status: 404,
    body: { success: false, error: 'Drawing not found' },
  },
  {
    name: "line alert on another account's drawing",
    route: '/api/alerts/line',
    kind: 'drawing',
    arrange: () =>
      mockDb.drawing.findUnique.mockResolvedValue({ userId: OTHER }),
    call: () =>
      lineAttachPOST(
        call('/api/alerts/line', 'POST', { drawingId: ID, targetLevel: 'x' })
      ),
    status: 403,
    body: lineForbidden,
  },
  ...(
    [
      [
        'PATCH',
        () => drawingPATCH(call(`/api/drawings/${ID}`, 'PATCH', {}), at('id')),
      ],
      [
        'DELETE',
        () => drawingDELETE(call(`/api/drawings/${ID}`, 'DELETE'), at('id')),
      ],
    ] as const
  ).flatMap(([method, handler]): Refusal[] => [
    {
      name: `drawing ${method}, missing`,
      route: '/api/drawings/[id]',
      kind: 'drawing',
      call: handler,
      status: 404,
      body: lineMissing,
    },
    {
      name: `drawing ${method}, another account's`,
      route: '/api/drawings/[id]',
      kind: 'drawing',
      arrange: () =>
        mockDb.drawing.findUnique.mockResolvedValue({ userId: OTHER }),
      call: handler,
      status: 403,
      body: lineForbidden,
    },
  ]),
  ...(
    [
      [
        'GET',
        'access',
        '/api/notifications/[id]',
        () => notificationGET(call(`/api/notifications/${ID}`), at('id')),
      ],
      [
        'DELETE',
        'delete',
        '/api/notifications/[id]',
        () =>
          notificationDELETE(
            call(`/api/notifications/${ID}`, 'DELETE'),
            at('id')
          ),
      ],
      [
        'read',
        'update',
        '/api/notifications/[id]/read',
        () =>
          notificationReadPOST(
            call(`/api/notifications/${ID}/read`, 'POST'),
            at('id')
          ),
      ],
    ] as const
  ).flatMap(([method, verb, route, handler]): Refusal[] => [
    {
      name: `notification ${method}, missing`,
      route,
      kind: 'notification',
      call: handler,
      status: 404,
      body: noNotification,
    },
    {
      name: `notification ${method}, another account's`,
      route,
      kind: 'notification',
      arrange: () =>
        mockDb.notification.findUnique.mockResolvedValue({ userId: OTHER }),
      call: handler,
      status: 403,
      body: notYourNotification(verb),
    },
  ]),
  {
    name: 'session revoke',
    route: '/api/user/sessions/[id]',
    kind: 'session',
    call: () =>
      sessionDELETE(call(`/api/user/sessions/${ID}`, 'DELETE'), at('id')),
    status: 404,
    body: { error: 'Session not found or already revoked' },
  },
  {
    name: 'security alert read',
    route: '/api/user/security-alerts/[id]/read',
    kind: 'security-alert',
    call: () =>
      securityAlertPOST(
        call(`/api/user/security-alerts/${ID}/read`, 'POST'),
        at('id')
      ),
    status: 404,
    body: { error: 'Security alert not found' },
  },
  {
    name: 'invoice receipt',
    route: '/api/invoices/[id]/receipt',
    kind: 'invoice',
    call: () => receiptGET(call(`/api/invoices/${ID}/receipt`), at('id')),
    status: 404,
    body: { error: 'Receipt not found' },
  },
  {
    name: 'transfer order',
    route: '/api/payments/transfer/orders/[reference]',
    kind: 'transfer-order',
    call: () =>
      orderGET(call(`/api/payments/transfer/orders/${ID}`), at('reference')),
    status: 404,
    body: { error: 'Not found' },
  },
  {
    name: 'transfer slip',
    route: '/api/payments/transfer/orders/[reference]/slip',
    kind: 'transfer-order',
    call: () =>
      orderSlipPOST(
        call(
          `/api/payments/transfer/orders/${ID}/slip`,
          'POST',
          fileForm({ consent: 'true' })
        ),
        at('reference')
      ),
    status: 404,
    body: { error: 'Not found' },
  },
  {
    name: 'card payment, missing',
    route: '/api/payments/dlocal/[paymentId]',
    kind: 'card-payment',
    call: () => paymentGET(call(`/api/payments/dlocal/${ID}`), at('paymentId')),
    status: 404,
    body: { error: 'Payment not found' },
  },
  {
    name: "card payment, another account's",
    route: '/api/payments/dlocal/[paymentId]',
    kind: 'card-payment',
    arrange: () =>
      mockDb.payment.findFirst.mockResolvedValue({ userId: OTHER }),
    call: () => paymentGET(call(`/api/payments/dlocal/${ID}`), at('paymentId')),
    status: 403,
    body: { error: 'Access denied' },
  },
  ...(
    [
      ['GET', () => threadGET(call(`/api/chat/threads/${ID}`), at('id'))],
      [
        'rename',
        () =>
          threadPATCH(
            call(`/api/chat/threads/${ID}`, 'PATCH', { title: 't' }),
            at('id')
          ),
      ],
      [
        'delete',
        () => threadDELETE(call(`/api/chat/threads/${ID}`, 'DELETE'), at('id')),
      ],
    ] as const
  ).map(
    ([method, handler]): Refusal => ({
      name: `chat thread ${method}`,
      route: '/api/chat/threads/[id]',
      kind: 'chat-thread',
      call: handler,
      status: 404,
      body: missingThread,
    })
  ),
  {
    name: 'problem case appeal',
    route: '/api/reseller/problem-cases/[caseId]/appeal',
    kind: 'problem-case',
    call: () =>
      appealPOST(
        call(`/api/reseller/problem-cases/${ID}/appeal`, 'POST', {
          message: 'The code I paid for does not work at all, please help.',
        }),
        at('caseId')
      ),
    status: 404,
    body: missingCase,
  },
  {
    name: 'problem case reopen',
    route: '/api/reseller/problem-cases/[caseId]/reopen',
    kind: 'problem-case',
    call: () =>
      reopenPOST(
        call(`/api/reseller/problem-cases/${ID}/reopen`, 'POST'),
        at('caseId')
      ),
    status: 404,
    body: missingCase,
  },
  {
    name: 'problem case slip',
    route: '/api/reseller/problem-cases/[caseId]/slip',
    kind: 'problem-case',
    call: () =>
      caseSlipPOST(
        call(
          `/api/reseller/problem-cases/${ID}/slip`,
          'POST',
          fileForm({ consent: 'true' })
        ),
        at('caseId')
      ),
    status: 404,
    body: missingCase,
  },
  {
    name: 'review reply',
    route: '/api/reseller/reviews/[reviewId]/reply',
    kind: 'review',
    call: () =>
      replyPUT(
        call(`/api/reseller/reviews/${ID}/reply`, 'PUT', { body: 'Thank you' }),
        at('reviewId')
      ),
    status: 404,
    body: missingReview,
  },
  {
    name: 'review report',
    route: '/api/reseller/reviews/[reviewId]/report',
    kind: 'review',
    call: () =>
      reportPOST(
        call(`/api/reseller/reviews/${ID}/report`, 'POST', {
          reason: 'FAKE',
        }),
        at('reviewId')
      ),
    status: 404,
    body: missingReview,
  },
  {
    name: 'sample code',
    route: '/api/reseller/samples/[id]',
    kind: 'sample-code',
    call: () =>
      samplePATCH(call(`/api/reseller/samples/${ID}`, 'PATCH', {}), at('id')),
    status: 404,
    body: { error: 'Code not found', code: 'NOT_FOUND' },
  },
  {
    name: 'video claim with a screenshot',
    route: '/api/reseller/videos/[videoId]/bonus-claim',
    kind: 'video',
    call: () =>
      claimPOST(
        call(
          `/api/reseller/videos/${ID}/bonus-claim`,
          'POST',
          fileForm({
            reportedOrganicViews: '1000',
            analyticsCapturedAt: '2026-12-30T00:00:00.000Z',
          })
        ),
        at('videoId')
      ),
    status: 404,
    body: missingVideo,
  },
  {
    name: 'video claim with an upload that is not theirs',
    route: '/api/reseller/videos/[videoId]/bonus-claim',
    kind: 'video',
    call: () =>
      claimPOST(
        call(`/api/reseller/videos/${ID}/bonus-claim`, 'POST', {
          uploadId: 'upload-7',
        }),
        at('videoId')
      ),
    status: 404,
    body: { error: 'Upload not found', code: 'UPLOAD_NOT_FOUND' },
    id: 'upload-7',
  },
  {
    name: 'video upload url',
    route: '/api/reseller/videos/[videoId]/bonus-claim/upload-url',
    kind: 'video',
    call: () =>
      uploadUrlPOST(
        call(`/api/reseller/videos/${ID}/bonus-claim/upload-url`, 'POST', {
          contentType: 'video/mp4',
          bytes: 1000,
        }),
        at('videoId')
      ),
    status: 404,
    body: missingVideo,
  },
];

/** A body as operation-service writes it. */
const answered = (
  status: number,
  error: string,
  message: string = status === 403
    ? 'Forbidden Exception'
    : 'Not Found Exception'
) => ({ statusCode: status, message, error });

interface Forwarded {
  name: string;
  route: ObjectRoute;
  kind: string;
  call: () => Promise<Response>;
  status: number;
  body: Record<string, unknown>;
}

/** Refusals another service decides and the web app passes on. */
const FORWARDED: Forwarded[] = [
  {
    name: 'alert GET',
    route: '/api/alerts/[id]',
    kind: 'alert',
    call: () => alertGET(call(`/api/alerts/${ID}`), at('id')),
    status: 403,
    body: answered(403, 'Forbidden'),
  },
  {
    name: 'alert PATCH',
    route: '/api/alerts/[id]',
    kind: 'alert',
    call: () => alertPATCH(call(`/api/alerts/${ID}`, 'PATCH', {}), at('id')),
    status: 404,
    body: answered(404, 'Alert not found'),
  },
  {
    name: 'alert DELETE',
    route: '/api/alerts/[id]',
    kind: 'alert',
    call: () => alertDELETE(call(`/api/alerts/${ID}`, 'DELETE'), at('id')),
    status: 403,
    body: answered(403, 'Forbidden'),
  },
  {
    name: 'line alert PATCH',
    route: '/api/alerts/line/[id]',
    kind: 'line-alert',
    call: () =>
      linePATCH(call(`/api/alerts/line/${ID}`, 'PATCH', {}), at('id')),
    status: 404,
    body: answered(404, 'Not found'),
  },
  {
    name: 'line alert DELETE',
    route: '/api/alerts/line/[id]',
    kind: 'line-alert',
    call: () => lineDELETE(call(`/api/alerts/line/${ID}`, 'DELETE'), at('id')),
    status: 403,
    body: answered(403, 'Forbidden'),
  },
  {
    name: 'line alert on a drawing',
    route: '/api/alerts/line',
    kind: 'drawing',
    call: () =>
      lineAttachPOST(
        call('/api/alerts/line', 'POST', { drawingId: ID, targetLevel: 'x' })
      ),
    status: 404,
    body: answered(404, 'Drawing not found'),
  },
  {
    name: 'drawing PATCH',
    route: '/api/drawings/[id]',
    kind: 'drawing',
    call: () =>
      drawingPATCH(call(`/api/drawings/${ID}`, 'PATCH', {}), at('id')),
    status: 404,
    body: answered(404, 'Not found'),
  },
  {
    name: 'drawing DELETE',
    route: '/api/drawings/[id]',
    kind: 'drawing',
    call: () => drawingDELETE(call(`/api/drawings/${ID}`, 'DELETE'), at('id')),
    status: 403,
    body: answered(403, 'Forbidden'),
  },
  {
    name: 'notification GET',
    route: '/api/notifications/[id]',
    kind: 'notification',
    call: () => notificationGET(call(`/api/notifications/${ID}`), at('id')),
    status: 403,
    body: answered(
      403,
      'Forbidden',
      'You do not have permission to access this notification'
    ),
  },
  {
    name: 'notification DELETE',
    route: '/api/notifications/[id]',
    kind: 'notification',
    call: () =>
      notificationDELETE(call(`/api/notifications/${ID}`, 'DELETE'), at('id')),
    status: 404,
    body: answered(404, 'Not found', 'Notification not found'),
  },
  {
    name: 'notification read',
    route: '/api/notifications/[id]/read',
    kind: 'notification',
    call: () =>
      notificationReadPOST(
        call(`/api/notifications/${ID}/read`, 'POST'),
        at('id')
      ),
    status: 403,
    body: answered(
      403,
      'Forbidden',
      'You do not have permission to update this notification'
    ),
  },
  {
    name: 'session revoke',
    route: '/api/user/sessions/[id]',
    kind: 'session',
    call: () =>
      sessionDELETE(call(`/api/user/sessions/${ID}`, 'DELETE'), at('id')),
    status: 404,
    body: answered(404, 'Not Found', 'Session not found or already revoked'),
  },
  {
    name: 'security alert read',
    route: '/api/user/security-alerts/[id]/read',
    kind: 'security-alert',
    call: () =>
      securityAlertPOST(
        call(`/api/user/security-alerts/${ID}/read`, 'POST'),
        at('id')
      ),
    status: 404,
    body: answered(404, 'Not Found', 'Security alert not found'),
  },
];

/** Refusals that are about the plan, not the object: the same 403, another body. */
const PLAN_LIMITS: Array<[string, () => Promise<Response>]> = [
  [
    'alert PATCH on a free plan',
    () => {
      mockDb.user.findUnique.mockResolvedValue({ tier: 'FREE', role: 'USER' });
      return alertPATCH(call(`/api/alerts/${ID}`, 'PATCH', {}), at('id'));
    },
  ],
  [
    'line alert PATCH on a free plan',
    () => {
      mockSession.mockResolvedValue({
        user: { id: 'user-1', tier: 'FREE', role: 'USER' },
      });
      return linePATCH(call(`/api/alerts/line/${ID}`, 'PATCH', {}), at('id'));
    },
  ],
  [
    'line alert on a full account',
    () => {
      mockDb.drawing.findUnique.mockResolvedValue({
        id: ID,
        userId: 'user-1',
        type: 'HLINE',
        anchors: [{ time: 1, price: 2 }],
        style: {},
        symbol: 'XAUUSD',
        timeframe: 'M5',
      });
      mockDb.alert.count.mockResolvedValue(99);
      return lineAttachPOST(
        call('/api/alerts/line', 'POST', {
          drawingId: ID,
          targetLevel: 'line',
        })
      );
    },
  ],
];

async function reports(): Promise<Array<Record<string, unknown>>> {
  for (const task of mockAfterTasks.splice(0)) await task();
  return mockEmit.mock.calls.map(([draft]) => draft as Record<string, unknown>);
}

const expected = (
  refusal: { route: ObjectRoute; kind: string; status: number },
  id: string = ID
) =>
  expect.objectContaining({
    ruleId: 'UB-AUTHZ-002',
    actorId: 'user-1',
    attributable: true,
    ctx: expect.objectContaining({
      route: refusal.route,
      status: refusal.status,
    }),
    evidence: { field: refusal.kind, valueSha256: digest(id) },
  });

const answerOf = async (response: Response): Promise<[number, unknown]> => [
  response.status,
  await response.json(),
];

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockAfterTasks.length = 0;
  mockAfterBroken = false;
  mockForwarding = false;
  mockReviewsOn = true;
  mockSession.mockResolvedValue({
    user: { id: 'user-1', tier: 'PRO', role: 'USER' },
  });
  mockDb.user.findUnique.mockResolvedValue({
    id: 'user-1',
    role: 'USER',
    tier: 'PRO',
    name: 'A',
    email: 'a@example.com',
  });
  mockDb.securityAlert.updateMany.mockResolvedValue({ count: 0 });
  mockDb.$transaction.mockImplementation(
    async (work: (tx: typeof mockDb) => unknown) => work(mockDb)
  );
  mockRevoke.mockResolvedValue(false);
  mockThread.get.mockResolvedValue(null);
  mockThread.rename.mockResolvedValue({ ok: false, code: 'NOT_FOUND' });
  mockThread.remove.mockResolvedValue(false);
  mockOrder.get.mockResolvedValue(null);
  mockOrder.attach.mockResolvedValue({ ok: false, reason: 'NOT_FOUND' });
});
afterEach(() => jest.restoreAllMocks());

describe('a refusal the web app decides', () => {
  it.each(LOCAL)('$name: answers as before and reports it', async (refusal) => {
    refusal.arrange?.();
    await expect(answerOf(await refusal.call())).resolves.toEqual([
      refusal.status,
      refusal.body,
    ]);
    await expect(reports()).resolves.toEqual([
      expected(refusal, refusal.id ?? ID),
    ]);
  });

  it.each(LOCAL)(
    '$name: answers the same when the report cannot be made',
    async (refusal) => {
      mockAfterBroken = true;
      refusal.arrange?.();
      await expect(answerOf(await refusal.call())).resolves.toEqual([
        refusal.status,
        refusal.body,
      ]);
    }
  );

  it.each(LOCAL)('$name: reports nothing for an administrator', async (r) => {
    mockSession.mockResolvedValue({
      user: { id: 'user-1', tier: 'PRO', role: 'ADMIN' },
    });
    mockDb.user.findUnique.mockResolvedValue({ role: 'ADMIN', tier: 'PRO' });
    r.arrange?.();
    await r.call();
    await expect(reports()).resolves.toEqual([]);
  });

  it('never sends the id itself', async () => {
    await LOCAL[0]!.call();
    expect(JSON.stringify(await reports())).not.toContain(ID);
  });
});

describe('a refusal another service decides', () => {
  beforeEach(() => {
    mockForwarding = true;
  });

  it.each(FORWARDED)('$name: passes it on and reports it', async (refusal) => {
    mockForward.mockRejectedValue(
      new OperationServiceError(refusal.status, refusal.body)
    );
    await expect(answerOf(await refusal.call())).resolves.toEqual([
      refusal.status,
      refusal.body,
    ]);
    await expect(reports()).resolves.toEqual([expected(refusal)]);
  });

  it.each(FORWARDED)(
    '$name: reports nothing for a success',
    async (refusal) => {
      mockForward.mockResolvedValue({ status: 200, body: { success: true } });
      await expect(answerOf(await refusal.call())).resolves.toEqual([
        200,
        { success: true },
      ]);
      await expect(reports()).resolves.toEqual([]);
    }
  );

  it.each(FORWARDED)(
    '$name: reports nothing when the service fails or refuses the plan',
    async (refusal) => {
      for (const [status, body] of [
        [500, answered(500, 'Internal Server Error', 'Internal server error')],
        [403, answered(403, 'Alerts are a PRO feature', 'Upgrade to PRO')],
        [401, answered(401, 'Unauthorized', 'Unauthorized Exception')],
      ] as const) {
        mockForward.mockRejectedValue(new OperationServiceError(status, body));
        await expect(answerOf(await refusal.call())).resolves.toEqual([
          status,
          body,
        ]);
      }
      await expect(reports()).resolves.toEqual([]);
    }
  );

  it('forwards a line alert request with its body untouched', async () => {
    let seen = '';
    mockForward.mockImplementation(async (request: NextRequest) => {
      seen = await request.text();
      return { status: 201, body: { success: true } };
    });
    await lineAttachPOST(
      call('/api/alerts/line', 'POST', { drawingId: ID, targetLevel: 'x' })
    );
    expect(JSON.parse(seen)).toEqual({ drawingId: ID, targetLevel: 'x' });
    expect(mockForward.mock.calls[0]!.slice(1)).toEqual(['/alerts/line']);
  });

  it('passes on and reports a payout recipient that is not theirs', async () => {
    const body = {
      statusCode: 404,
      message: 'Not Found Exception',
      error: 'Recipient not found',
    };
    mockRevalidate.mockRejectedValue(new MoneyServiceError(404, body));
    const response = await revalidatePOST(
      call(`/api/wise/recipients/${ID}/revalidate`, 'POST'),
      at('id')
    );
    await expect(answerOf(response)).resolves.toEqual([404, body]);
    await expect(reports()).resolves.toEqual([
      expected({
        route: '/api/wise/recipients/[id]/revalidate',
        kind: 'payout-recipient',
        status: 404,
      }),
    ]);
  });

  it('reports nothing for an account without a partner profile', async () => {
    const body = {
      statusCode: 404,
      message: 'Affiliate profile not found',
      error: 'Profile not found',
    };
    mockRevalidate.mockRejectedValue(new MoneyServiceError(404, body));
    const response = await revalidatePOST(
      call(`/api/wise/recipients/${ID}/revalidate`, 'POST'),
      at('id')
    );
    await expect(answerOf(response)).resolves.toEqual([404, body]);
    await expect(reports()).resolves.toEqual([]);
  });
});

describe('a refusal about the plan or a switched-off feature', () => {
  it.each(PLAN_LIMITS)('%s is not reported', async (_, handler) => {
    const response = await handler();
    expect(response.status).toBe(403);
    await expect(reports()).resolves.toEqual([]);
  });

  it('a reseller whose reviews are switched off is not reported', async () => {
    mockReviewsOn = false;
    const response = await replyPUT(
      call(`/api/reseller/reviews/${ID}/reply`, 'PUT', { body: 'Thank you' }),
      at('reviewId')
    );
    await expect(answerOf(response)).resolves.toEqual([
      404,
      { error: 'Not found', code: 'NOT_FOUND' },
    ]);
    await expect(reports()).resolves.toEqual([]);
  });
});

describe('a request that succeeds', () => {
  it.each([
    [
      'an own alert',
      () => {
        mockDb.alert.findUnique.mockResolvedValue({ userId: 'user-1' });
        return alertDELETE(call(`/api/alerts/${ID}`, 'DELETE'), at('id'));
      },
    ],
    [
      'an own drawing',
      () => {
        mockDb.drawing.findUnique.mockResolvedValue({ userId: 'user-1' });
        mockDb.drawingAlert.findMany.mockResolvedValue([]);
        return drawingDELETE(call(`/api/drawings/${ID}`, 'DELETE'), at('id'));
      },
    ],
    [
      'an own transfer order',
      () => {
        mockOrder.get.mockResolvedValue({ reference: 'DT-1' });
        return orderGET(
          call(`/api/payments/transfer/orders/${ID}`),
          at('reference')
        );
      },
    ],
    [
      'an own chat thread',
      () => {
        mockThread.remove.mockResolvedValue(true);
        return threadDELETE(
          call(`/api/chat/threads/${ID}`, 'DELETE'),
          at('id')
        );
      },
    ],
  ])('%s is not reported', async (_, handler) => {
    const response = await handler();
    expect(response.status).toBe(200);
    await expect(reports()).resolves.toEqual([]);
  });
});
