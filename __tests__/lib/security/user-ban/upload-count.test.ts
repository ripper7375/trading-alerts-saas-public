/**
 * @jest-environment node
 */
/**
 * UB-6c3, rule UB-UPL-002: one upload of a signed-in account is noted, for the engine to count.
 */

import { parseUbSignalEnvelope } from '@trading-alerts/types/user-ban';

const mockEmit = jest.fn();
const mockAfterTasks: Array<() => unknown> = [];
let mockAfterBroken = false;

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  after: (task: () => unknown) => {
    if (mockAfterBroken) throw new Error('outside a request');
    mockAfterTasks.push(task);
  },
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));
const mockFindUser = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: { user: { findUnique: (...a: unknown[]) => mockFindUser(...a) } },
}));

import { reportUploadAttempt } from '@/lib/security/user-ban/upload-signal';

const PATH = '/api/payments/transfer/orders/DT23456789AB/slip';

function request(headers: Record<string, string> = {}): Request {
  return new Request(`https://davintrade.app${PATH}`, {
    method: 'POST',
    headers: {
      host: 'davintrade.app',
      origin: 'https://davintrade.app',
      'sec-fetch-site': 'same-origin',
      'x-vercel-forwarded-for': '203.0.113.7',
      ...headers,
    },
  });
}

async function attempt(
  over: { role?: string; headers?: Record<string, string> } = {}
): Promise<void> {
  reportUploadAttempt({
    userId: 'user-1',
    role: over.role ?? 'USER',
    request: request(over.headers),
  });
  for (const task of mockAfterTasks.splice(0)) await task();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAfterTasks.length = 0;
  mockAfterBroken = false;
  mockFindUser.mockResolvedValue({ id: 'user-1', role: 'USER' });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

it('publishes the upload under its route template, with nothing of the file', async () => {
  await attempt();

  expect(mockEmit).toHaveBeenCalledTimes(1);
  const [draft] = mockEmit.mock.calls[0]!;
  expect(draft).toMatchObject({
    ruleId: 'UB-UPL-002',
    actorId: 'user-1',
    attributable: true,
    ctx: {
      method: 'POST',
      route: '/api/payments/transfer/orders/[param]/slip',
    },
  });
  expect(draft.evidence).toBeUndefined();
  expect(
    parseUbSignalEnvelope({
      v: 1,
      id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      ts: new Date().toISOString(),
      src: 'web-api',
      ruleId: draft.ruleId,
      userId: draft.actorId,
      attributable: true,
      authKind: 'cookie',
      ctx: draft.ctx,
      net: draft.net,
      device: draft.device,
    }).success
  ).toBe(true);
});

it('publishes nothing of an administrator, whatever the session says', async () => {
  await attempt({ role: 'ADMIN' });
  expect(mockAfterTasks).toHaveLength(0);
  mockFindUser.mockResolvedValue({ id: 'user-1', role: 'ADMIN' });
  await attempt();
  expect(mockEmit).not.toHaveBeenCalled();
});

it.each<[string, Record<string, string>]>([
  ['from another site', { 'sec-fetch-site': 'cross-site' }],
  ['with a foreign origin', { origin: 'https://elsewhere.example' }],
  ['by a prefetch', { 'sec-purpose': 'prefetch' }],
])('publishes nothing of an upload %s', async (_, headers) => {
  await attempt({ headers });
  expect(mockEmit).not.toHaveBeenCalled();
});

it('throws nothing when the report cannot be made', async () => {
  mockFindUser.mockRejectedValue(new Error('database away'));
  await expect(attempt()).resolves.toBeUndefined();
  mockAfterBroken = true;
  await expect(attempt()).resolves.toBeUndefined();
  expect(mockEmit).not.toHaveBeenCalled();
});
