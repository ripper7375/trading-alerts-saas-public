/**
 * @jest-environment node
 */
/**
 * UB-6c3: the three AI chat question routes report a thread that is not the account's, and answer
 * exactly as they did. The route files, their route layer, the gate and the thread port are the
 * real ones.
 */

import { createHash } from 'node:crypto';

const mockEmit = jest.fn();
const mockAfterTasks: Array<() => unknown> = [];

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  // the message route also hands its own run over here
  after: (task: () => unknown) => mockAfterTasks.push(task),
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));
const mockFindUser = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: { user: { findUnique: (...a: unknown[]) => mockFindUser(...a) } },
}));
const mockGetThread = jest.fn();
jest.mock('@/lib/platform/chat/threads-store', () => ({
  getThread: (...a: unknown[]) => mockGetThread(...a),
}));

jest.mock('@/lib/auth/session', () =>
  jest
    .requireActual<
      typeof import('./intake/helpers/mocks')
    >('./intake/helpers/mocks')
    .sessionModule()
);
jest.mock('@/lib/i18n/server-locale', () =>
  jest
    .requireActual<
      typeof import('./intake/helpers/mocks')
    >('./intake/helpers/mocks')
    .localeModule()
);
jest.mock('@/lib/engine4/store/profile-store', () =>
  jest
    .requireActual<
      typeof import('./intake/helpers/mocks')
    >('./intake/helpers/mocks')
    .profileStoreModule()
);
jest.mock('@/lib/active-indicator/gateway-client', () =>
  jest
    .requireActual<
      typeof import('./intake/helpers/mocks')
    >('./intake/helpers/mocks')
    .gatewayModule()
);
jest.mock('@/lib/db/market-prisma', () =>
  jest
    .requireActual<
      typeof import('./intake/helpers/mocks')
    >('./intake/helpers/mocks')
    .marketPrismaModule()
);
jest.mock('@/lib/platform/metering/ledger-port', () =>
  jest
    .requireActual<
      typeof import('./intake/helpers/mocks')
    >('./intake/helpers/mocks')
    .ledgerPortModule()
);

import { POST as messagePOST } from '@/app/api/chat/message/route';
import { POST as instantPOST } from '@/app/api/intake/instant/route';
import { POST as typedPOST } from '@/app/api/intake/route';

import { ENV, USER_ID, resetAll, signIn } from './intake/helpers/mocks';

const ORIGINAL_ENV = process.env;
const FOREIGN = 'th_of_somebody_else';
const OWN_OTHER_SYMBOL = 'th_mine_euro';

const digest = (id: string): string =>
  createHash('sha256').update(id).digest('hex');

function post(path: string, body: unknown): Request {
  return new Request(`https://davintrade.app${path}`, {
    method: 'POST',
    headers: {
      host: 'davintrade.app',
      origin: 'https://davintrade.app',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

interface Route {
  route: string;
  call: (threadId: string | undefined) => Promise<Response>;
}

const ROUTES: Route[] = [
  {
    route: '/api/intake',
    call: (threadId) =>
      typedPOST(
        post('/api/intake', { question: 'Should I buy gold now', threadId })
      ),
  },
  {
    route: '/api/intake/instant',
    call: (threadId) =>
      instantPOST(
        post('/api/intake/instant', {
          kind: 'INSTANT_M5_INSPECT',
          threadId,
        })
      ),
  },
  {
    route: '/api/chat/message',
    call: (threadId) =>
      messagePOST(
        post('/api/chat/message', {
          client_request_id: '3f0c8a52-1d4e-4c7a-9b0e-000000000001',
          question: 'What is the direction of gold now?',
          thread_id: threadId,
        })
      ),
  },
];

/** What was left to do after the answer. */
async function afterwards(): Promise<void> {
  for (const task of mockAfterTasks.splice(0)) await task();
}

const reports = (): unknown[] => mockEmit.mock.calls.map(([draft]) => draft);

beforeEach(() => {
  jest.clearAllMocks();
  mockAfterTasks.length = 0;
  process.env = { ...ORIGINAL_ENV, ...ENV, REPLY_ENABLED: 'true' };
  resetAll();
  signIn('PRO');
  mockFindUser.mockResolvedValue({ id: USER_ID, role: 'USER' });
  mockGetThread.mockImplementation(async (_user: string, id: string) =>
    id === OWN_OTHER_SYMBOL ? { id, symbol: 'EURUSD' } : null
  );
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  jest.restoreAllMocks();
});

describe.each(ROUTES)('$route', ({ route, call }) => {
  const refused = async (threadId: string): Promise<void> => {
    const response = await call(threadId);
    expect(response.status).toBe(422);
    expect((await response.json()).error).toEqual({
      code: 'THREAD_INVALID',
      message: 'The thread is not available for this symbol.',
    });
  };

  it('answers as before and reports a thread that is not the account’s', async () => {
    await refused(FOREIGN);
    await afterwards();

    expect(reports()).toEqual([
      expect.objectContaining({
        ruleId: 'UB-AUTHZ-002',
        actorId: USER_ID,
        attributable: true,
        ctx: expect.objectContaining({ method: 'POST', route, status: 422 }),
        evidence: { field: 'chat-thread', valueSha256: digest(FOREIGN) },
      }),
    ]);
    expect(JSON.stringify(mockEmit.mock.calls)).not.toContain(FOREIGN);
  });

  it('reports nothing of the account’s own thread, refused for its symbol', async () => {
    await refused(OWN_OTHER_SYMBOL);
    await afterwards();
    expect(reports()).toEqual([]);
  });

  it('reports nothing of a question that names no thread', async () => {
    await (await call(undefined)).text();
    await afterwards();
    expect(reports()).toEqual([]);
  });

  it('reports nothing of an administrator', async () => {
    mockFindUser.mockResolvedValue({ id: USER_ID, role: 'ADMIN' });
    await refused(FOREIGN);
    await afterwards();
    expect(reports()).toEqual([]);
  });

  it('answers as before when the report cannot be made', async () => {
    mockFindUser.mockRejectedValue(new Error('database away'));
    await refused(FOREIGN);
    await afterwards();
    expect(reports()).toEqual([]);

    mockFindUser.mockResolvedValue({ id: USER_ID, role: 'USER' });
    mockEmit.mockRejectedValue(new Error('redis away'));
    await refused(FOREIGN);
    await afterwards();
  });
});
