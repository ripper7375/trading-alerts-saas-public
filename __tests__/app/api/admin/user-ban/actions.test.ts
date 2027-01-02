/**
 * @jest-environment node
 */
/**
 * The User Ban console's action routes (order UB-3, section 5.3). Each calls `requireAdmin()` first
 * and forwards to operation-service with the admin's own session; refusal codes come back in
 * `code`; a 504 stays a 504; a gate that was not written is re-synced once.
 */

import { NextRequest } from 'next/server';

const mockRequireAdmin = jest.fn();
const mockSearch = jest.fn();
const mockCall = jest.fn();
const mockToken = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
jest.mock('@/lib/admin/user-ban/read', () => ({
  searchBanCandidates: (...a: unknown[]) => mockSearch(...a),
}));
jest.mock('@/lib/operation-service/client', () => {
  class OperationServiceError extends Error {
    constructor(
      public status: number,
      public body: Record<string, unknown>
    ) {
      super('ops');
    }
  }
  return {
    OperationServiceError,
    callOperationServiceWithTokenStatus: (...a: unknown[]) => mockCall(...a),
    getOperationServiceToken: () => mockToken(),
  };
});

import { POST as removeEntry } from '@/app/api/admin/user-ban/blocklist/[id]/remove/route';
import { GET as blockCandidates } from '@/app/api/admin/user-ban/cases/[ref]/block-candidates/route';
import { POST as billingPause } from '@/app/api/admin/user-ban/cases/[ref]/billing-pause/route';
import { POST as billingResume } from '@/app/api/admin/user-ban/cases/[ref]/billing-resume/route';
import { POST as cancel } from '@/app/api/admin/user-ban/cases/[ref]/cancel-termination/route';
import { POST as keepSuspended } from '@/app/api/admin/user-ban/cases/[ref]/keep-suspended/route';
import { POST as note } from '@/app/api/admin/user-ban/cases/[ref]/note/route';
import { POST as resync } from '@/app/api/admin/user-ban/cases/[ref]/resync/route';
import { POST as terminate } from '@/app/api/admin/user-ban/cases/[ref]/terminate/route';
import { POST as unban } from '@/app/api/admin/user-ban/cases/[ref]/unban/route';
import { POST as undo } from '@/app/api/admin/user-ban/cases/[ref]/undo-terminate/route';
import {
  GET as search,
  POST as manualBan,
} from '@/app/api/admin/user-ban/manual-ban/route';
import { POST as allowSignup } from '@/app/api/admin/user-ban/signups/[ref]/allow/route';
import { POST as review } from '@/app/api/admin/user-ban/watchlist/[userId]/review/route';
import { AuthError } from '@/lib/auth/errors';
import { OperationServiceError } from '@/lib/operation-service/client';

const REF = 'BC-ABC123';
const STEP_UP = { 'X-UserBan-Step-Up': 'step-up-token' };

const request = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const context = (ref = REF) => ({ params: Promise.resolve({ ref }) });

const entryContext = (id = 'entry-1') => ({ params: Promise.resolve({ id }) });

const reasonBody = { reason: 'spoke to the person' };

const reviewBody = {
  verdict: 'false_positive',
  note: 'an ordinary client retrying',
  seenAt: '2027-01-02T10:00:00.000Z',
};
const userContext = (userId = 'user-1') => ({
  params: Promise.resolve({ userId }),
});

const terminateBody = {
  expectedVersion: 2,
  reason: 'repeated abuse',
  confirmation: `TERMINATE ${REF}`,
};

/** Every case action with a good request, what it must send on, and a bad request. */
const billingBody = { expectedVersion: 2, reason: 'renewal is close' };

const ACTIONS = {
  'billing-pause': {
    call: (ref?: string) => billingPause(request(billingBody), context(ref)),
    path: '/internal/user-ban/billing-pause',
    sent: { caseRef: REF, ...billingBody },
    stepUp: false,
    bad: () => billingPause(request({ expectedVersion: 2 }), context()),
  },
  'billing-resume': {
    call: (ref?: string) => billingResume(request(billingBody), context(ref)),
    path: '/internal/user-ban/billing-resume',
    sent: { caseRef: REF, ...billingBody },
    stepUp: false,
    bad: () =>
      billingResume(request({ expectedVersion: 2, reason: 'ab' }), context()),
  },
  unban: {
    call: (ref?: string) =>
      unban(
        request({ expectedVersion: 2, note: 'false positive' }),
        context(ref)
      ),
    path: '/internal/user-ban/unban',
    sent: { caseRef: REF, expectedVersion: 2, note: 'false positive' },
    stepUp: false,
    bad: () => unban(request({ note: 'no version' }), context()),
  },
  'keep-suspended': {
    call: (ref?: string) =>
      keepSuspended(
        request({ expectedVersion: 2, note: 'still abusive' }),
        context(ref)
      ),
    path: '/internal/user-ban/keep-suspended',
    sent: { caseRef: REF, expectedVersion: 2, note: 'still abusive' },
    stepUp: false,
    bad: () => keepSuspended(request({ note: 'no version' }), context()),
  },
  terminate: {
    call: (ref?: string) =>
      terminate(request(terminateBody, STEP_UP), context(ref)),
    path: '/internal/user-ban/terminate',
    sent: { caseRef: REF, ...terminateBody },
    stepUp: true,
    bad: () =>
      terminate(
        request({ expectedVersion: 2, reason: 'ab' }, STEP_UP),
        context()
      ),
  },
  cancel: {
    call: (ref?: string) =>
      cancel(request({ expectedVersion: 2 }), context(ref)),
    path: '/internal/user-ban/cancel-termination-request',
    sent: { caseRef: REF, expectedVersion: 2 },
    stepUp: false,
    bad: () => cancel(request({ expectedVersion: -1 }), context()),
  },
  undo: {
    call: (ref?: string) =>
      undo(request({ expectedVersion: 2 }, STEP_UP), context(ref)),
    path: '/internal/user-ban/undo-terminate',
    sent: { caseRef: REF, expectedVersion: 2 },
    stepUp: true,
    bad: () => undo(request('not json', STEP_UP), context()),
  },
  resync: {
    call: (ref?: string) => resync(request({}), context(ref)),
    path: '/internal/user-ban/resync',
    sent: { caseRef: REF },
    stepUp: false,
    bad: null,
  },
  note: {
    call: (ref?: string) =>
      note(request({ text: 'called the user' }), context(ref)),
    path: '/internal/user-ban/note',
    sent: { caseRef: REF, text: 'called the user' },
    stepUp: false,
    bad: () => note(request({ text: '  ' }), context()),
  },
  // UB-7d1
  review: {
    call: (id = 'user-1') => review(request(reviewBody), userContext(id)),
    path: '/internal/user-ban/review-signals',
    sent: { userId: 'user-1', ...reviewBody },
    stepUp: false,
    bad: () =>
      review(request({ ...reviewBody, verdict: 'unsure' }), userContext()),
  },
  // UB-5c
  'allow-signup': {
    call: (ref = 'SB-ABC123') => allowSignup(request(reasonBody), context(ref)),
    path: '/internal/user-ban/allow-signup',
    sent: { signupRef: 'SB-ABC123', ...reasonBody },
    stepUp: false,
    bad: () => allowSignup(request({ reason: 'ab' }), context('SB-ABC123')),
  },
  'remove-block-entry': {
    call: (id?: string) =>
      removeEntry(request(reasonBody, STEP_UP), entryContext(id)),
    path: '/internal/user-ban/remove-block-entry',
    sent: { entryId: 'entry-1', ...reasonBody },
    stepUp: true,
    bad: () => removeEntry(request({}, STEP_UP), entryContext()),
  },
};

const banRequest = () =>
  manualBan(request({ userId: 'user-1', reason: 'scraping' }));

const WRITES: [string, () => Promise<Response>][] = [
  ...Object.entries(ACTIONS).map(
    ([name, action]): [string, () => Promise<Response>] => [
      name,
      () => action.call(),
    ]
  ),
  ['manual ban', banRequest],
];

const ALL: [string, () => Promise<Response>][] = [
  ...WRITES,
  ['search', () => search(new NextRequest('http://localhost/x?q=alice'))],
];

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockSearch.mockResolvedValue([]);
  mockToken.mockResolvedValue('session-token');
  mockCall.mockReset();
  mockCall.mockResolvedValue({
    status: 200,
    body: { outcome: 'done', caseRef: REF, gate: 'synced' },
  });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('every action route', () => {
  it.each(ALL)('%s refuses without requireAdmin', async (_name, call) => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('No', 'ADMIN_REQUIRED', 403)
    );
    const response = await call();
    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockCall).not.toHaveBeenCalled();
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it.each(Object.entries(ACTIONS))(
    '%s forwards to operation-service with the admin session',
    async (_name, action) => {
      const response = await action.call();

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(mockCall).toHaveBeenCalledTimes(1);
      const [path, token, init] = mockCall.mock.calls[0]!;
      expect(path).toBe(action.path);
      expect(token).toBe('session-token');
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body)).toEqual(action.sent);
      expect(init.headers?.['X-UserBan-Step-Up']).toBe(
        action.stepUp ? 'step-up-token' : undefined
      );
    }
  );

  // A review names an account id, which has no form of its own to check.
  it.each(Object.entries(ACTIONS).filter(([name]) => name !== 'review'))(
    '%s refuses a malformed reference without calling',
    async (_name, action) => {
      expect((await action.call('../x')).status).toBe(404);
      expect(mockCall).not.toHaveBeenCalled();
    }
  );

  it.each(Object.entries(ACTIONS).filter(([, action]) => action.bad))(
    '%s refuses a bad body without calling',
    async (_name, action) => {
      expect((await action.bad!()).status).toBe(400);
      expect(mockCall).not.toHaveBeenCalled();
    }
  );

  it.each(WRITES)('%s is 401 without a session token', async (_name, call) => {
    mockToken.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(mockCall).not.toHaveBeenCalled();
  });
});

describe('step-up', () => {
  it.each([
    ['terminate', () => terminate(request(terminateBody), context())],
    ['undo', () => undo(request({ expectedVersion: 2 }), context())],
    [
      'remove-block-entry',
      () => removeEntry(request(reasonBody), entryContext()),
    ],
  ] as const)('%s without a token is STEP_UP_REQUIRED', async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(401);
    expect((await response.json()).code).toBe('STEP_UP_REQUIRED');
    expect(mockCall).not.toHaveBeenCalled();
  });
});

describe('refusals of the service', () => {
  it.each([
    [409, 'CASE_VERSION_CONFLICT'],
    [409, 'SECOND_ADMIN_REQUIRED'],
    [401, 'STEP_UP_REQUIRED'],
    [503, 'STEP_UP_UNAVAILABLE'],
  ])('passes a %i %s on, the code in `code`', async (status, code) => {
    mockCall.mockRejectedValue(
      new OperationServiceError(status, { error: code, message: 'No' })
    );
    const response = await ACTIONS.terminate.call();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: 'No', code });
  });

  it('passes a refusal on from the manual ban', async () => {
    mockCall.mockRejectedValue(
      new OperationServiceError(409, {
        error: 'TARGET_ALLOWLISTED',
        message: 'No',
      })
    );
    const response = await banRequest();
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe('TARGET_ALLOWLISTED');
  });

  it('keeps a 504 a 504 (unknown outcome) and never retries', async () => {
    mockCall.mockRejectedValue(
      new OperationServiceError(504, { error: 'Gateway timeout' })
    );
    const response = await ACTIONS.unban.call();
    expect(response.status).toBe(504);
    expect(mockCall).toHaveBeenCalledTimes(1);
  });

  it('gives the field messages of a validation refusal as one string', async () => {
    mockCall.mockRejectedValue(
      new OperationServiceError(400, {
        error: 'Bad Request',
        message: ['one', 'two'] as unknown as string,
      })
    );
    const response = await ACTIONS.note.call();
    expect((await response.json()).error).toBe('one; two');
  });
});

describe('the sign-up block list (order UB-5b)', () => {
  const read = (ref = REF) =>
    blockCandidates(new NextRequest('http://localhost/x'), context(ref));

  it('asks operation-service what can be blocked, as the admin', async () => {
    const candidates = [{ kind: 'EMAIL', others: 0, suggested: true }];
    mockCall.mockResolvedValue({ status: 200, body: { candidates } });

    const response = await read();

    expect(await response.json()).toEqual({ candidates });
    expect(response.headers.get('cache-control')).toBe('no-store');
    const [path, token, init] = mockCall.mock.calls[0]!;
    expect(path).toBe('/internal/user-ban/block-candidates');
    expect(token).toBe('session-token');
    expect(JSON.parse(init.body)).toEqual({ caseRef: REF });
  });

  it('refuses without requireAdmin and for a malformed reference', async () => {
    expect((await read('../x')).status).toBe(404);
    mockRequireAdmin.mockRejectedValue(
      new AuthError('No', 'ADMIN_REQUIRED', 403)
    );
    expect((await read()).status).toBe(403);
    expect(mockCall).not.toHaveBeenCalled();
  });

  it('sends the ticked kinds with a terminate', async () => {
    await terminate(
      request({ ...terminateBody, block: ['EMAIL', 'IP'] }, STEP_UP),
      context()
    );

    expect(JSON.parse(mockCall.mock.calls[0]![2].body)).toEqual({
      caseRef: REF,
      ...terminateBody,
      block: ['EMAIL', 'IP'],
    });
  });

  it.each([[['IP_PREFIX']], [['EMAIL', 'x']], ['EMAIL']])(
    'refuses the kinds %j',
    async (block) => {
      const response = await terminate(
        request({ ...terminateBody, block }, STEP_UP),
        context()
      );

      expect(response.status).toBe(400);
      expect(mockCall).not.toHaveBeenCalled();
    }
  );
});

describe('gate: failed', () => {
  const failed = { outcome: 'unbanned', caseRef: REF, gate: 'failed' };

  it.each([
    ['unban', () => ACTIONS.unban.call()],
    ['terminate', () => ACTIONS.terminate.call()],
    ['undo', () => ACTIONS.undo.call()],
    ['manual ban', banRequest],
  ] as const)('%s re-syncs once by itself', async (_name, call) => {
    mockCall
      .mockResolvedValueOnce({ status: 200, body: failed })
      .mockResolvedValueOnce({
        status: 200,
        body: { caseRef: REF, gate: 'synced' },
      });

    const response = await call();

    expect(await response.json()).toEqual({ ...failed, gate: 'synced' });
    expect(mockCall).toHaveBeenCalledTimes(2);
    expect(mockCall.mock.calls[1]![0]).toBe('/internal/user-ban/resync');
    expect(JSON.parse(mockCall.mock.calls[1]![2].body)).toEqual({
      caseRef: REF,
    });
  });

  it('keeps the success and says failed when the re-sync fails too', async () => {
    mockCall
      .mockResolvedValueOnce({ status: 200, body: failed })
      .mockRejectedValueOnce(new OperationServiceError(504, {}));

    const response = await ACTIONS.unban.call();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(failed);
    expect(mockCall).toHaveBeenCalledTimes(2);
  });

  it('cannot re-sync a ban that has no case', async () => {
    const body = { outcome: 'already_banned', caseRef: null, gate: 'failed' };
    mockCall.mockResolvedValue({ status: 200, body });
    expect(await (await banRequest()).json()).toEqual(body);
    expect(mockCall).toHaveBeenCalledTimes(1);
  });

  it('does not loop on the resync route', async () => {
    mockCall.mockResolvedValue({
      status: 200,
      body: { caseRef: REF, gate: 'failed' },
    });
    await ACTIONS.resync.call();
    expect(mockCall).toHaveBeenCalledTimes(1);
  });
});

describe('manual ban', () => {
  it('forwards the user and the reason', async () => {
    await banRequest();
    const [path, token, init] = mockCall.mock.calls[0]!;
    expect(path).toBe('/internal/user-ban/ban');
    expect(token).toBe('session-token');
    expect(JSON.parse(init.body)).toEqual({
      userId: 'user-1',
      reason: 'scraping',
    });
  });

  it.each([
    { userId: 'user-1' },
    { userId: 'user-1', reason: 'ab' },
    { userId: 'user-1', reason: 'x'.repeat(451) },
    { userId: '', reason: 'scraping' },
  ])('refuses %j', async (body) => {
    expect((await manualBan(request(body))).status).toBe(400);
    expect(mockCall).not.toHaveBeenCalled();
  });

  it('searches by the trimmed term, no-store', async () => {
    mockSearch.mockResolvedValue([{ id: 'user-1' }]);
    const response = await search(
      new NextRequest('http://localhost/x?q=%20alice%20')
    );
    expect(mockSearch).toHaveBeenCalledWith('alice');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ users: [{ id: 'user-1' }] });
  });

  it.each(['', 'q=a', `q=${'x'.repeat(101)}`])(
    'does not search for "%s"',
    async (query) => {
      const response = await search(
        new NextRequest(`http://localhost/x?${query}`)
      );
      expect(response.status).toBe(400);
      expect(mockSearch).not.toHaveBeenCalled();
    }
  );
});

describe('a Stripe that does not answer (order UB-3e)', () => {
  it('passes the billing refusal through, so it is not read as unknown', async () => {
    mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
    mockToken.mockResolvedValue('session-token');
    mockCall.mockRejectedValue(
      new OperationServiceError(502, {
        error: 'BILLING_UNAVAILABLE',
        message: 'Stripe did not answer. Nothing was changed on the case',
      })
    );

    const response = await billingPause(
      request({ expectedVersion: 2, reason: 'renewal is close' }),
      context()
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      code: 'BILLING_UNAVAILABLE',
    });
  });
});
