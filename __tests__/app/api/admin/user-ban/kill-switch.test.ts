/**
 * @jest-environment node
 */
/**
 * GET and POST /api/admin/user-ban/kill-switch (order UB-3, section 5.4, K6): the Redis key
 * `ub:kill`, one audit row per change, a fresh authenticator check for the change, and a 503 with
 * the state unknown when Redis does not answer.
 */

import { NextRequest } from 'next/server';

const mockRedisStore = new Map<string, string>();
let mockRedisDown = false;
let mockWriteFails = false;
const mockRedis = {
  status: 'ready',
  set: jest.fn(async (key: string, value: string, ...args: unknown[]) => {
    if (mockRedisDown || (mockWriteFails && key === 'ub:kill')) {
      throw new Error('redis down');
    }
    if (args.includes('NX') && mockRedisStore.has(key)) return null;
    mockRedisStore.set(key, value);
    return 'OK';
  }),
  del: jest.fn(async (key: string) => {
    if (mockRedisDown || mockWriteFails) throw new Error('redis down');
    return mockRedisStore.delete(key) ? 1 : 0;
  }),
  exists: jest.fn(async (key: string) => {
    if (mockRedisDown) throw new Error('redis down');
    return mockRedisStore.has(key) ? 1 : 0;
  }),
};

let mockAudit: Array<Record<string, unknown>> = [];
let mockAuditFails = false;

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    // A row is kept only when the whole callback succeeds.
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      const rows = [...mockAudit];
      const result = await run({
        userBanAuditLog: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            if (mockAuditFails) throw new Error('audit not written');
            rows.push(data);
          },
        },
      });
      mockAudit = rows;
      return result;
    },
  },
}));

jest.mock('server-only', () => ({}));
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => mockRedis,
}));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: () => mockRequireAdmin(),
}));

import { GET, POST } from '@/app/api/admin/user-ban/kill-switch/route';
import { AuthError } from '@/lib/auth/errors';
import { signUserBanStepUp } from '@/lib/auth/two-factor-token';

const token = (): string => signUserBanStepUp({ userId: 'admin-1' });

const post = (body: unknown, stepUp: string | null = token()) =>
  POST(
    new NextRequest('http://localhost/api/admin/user-ban/kill-switch', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(stepUp ? { 'X-UserBan-Step-Up': stepUp } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );

const answer = async (response: Response) => ({
  status: response.status,
  body: await response.json(),
});

const savedSecret = process.env['NEXTAUTH_SECRET'];

beforeEach(() => {
  jest.clearAllMocks();
  process.env['NEXTAUTH_SECRET'] = 'user-ban-kill-switch-test-secret';
  mockRedisStore.clear();
  mockRedisDown = false;
  mockWriteFails = false;
  mockRedis.status = 'ready';
  mockAudit = [];
  mockAuditFails = false;
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterAll(() => {
  process.env['NEXTAUTH_SECRET'] = savedSecret;
});

describe('GET kill-switch', () => {
  it('says off, then on, no-store', async () => {
    const off = await GET();
    expect(off.headers.get('cache-control')).toBe('no-store');
    expect(await off.json()).toEqual({ state: 'off' });

    mockRedisStore.set('ub:kill', '1');
    expect(await (await GET()).json()).toEqual({ state: 'on' });
  });

  it('answers 503 with the state unknown when Redis does not answer', async () => {
    mockRedisDown = true;

    const { status, body } = await answer(await GET());

    expect(status).toBe(503);
    expect(body).toMatchObject({
      state: 'unknown',
      code: 'KILL_SWITCH_UNAVAILABLE',
    });
  });

  it('refuses a caller who is not a confirmed admin', async () => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('No', 'ADMIN_REQUIRED', 403)
    );

    expect((await GET()).status).toBe(403);
    expect(mockRedis.exists).not.toHaveBeenCalled();
  });
});

describe('POST kill-switch', () => {
  it('sets ub:kill and writes one audit row', async () => {
    const { status, body } = await answer(await post({ on: true }));

    expect(status).toBe(200);
    expect(body).toEqual({ state: 'on' });
    expect(mockRedisStore.get('ub:kill')).toBe('1');
    expect(mockAudit).toEqual([
      {
        actorType: 'ADMIN',
        actorId: 'admin-1',
        action: 'KILL_SWITCH_ON',
        detail: { stepUp: true },
      },
    ]);
  });

  it('deletes ub:kill and writes one audit row', async () => {
    mockRedisStore.set('ub:kill', '1');

    const { body } = await answer(await post({ on: false }));

    expect(body).toEqual({ state: 'off' });
    expect(mockRedisStore.has('ub:kill')).toBe(false);
    expect(mockAudit).toMatchObject([{ action: 'KILL_SWITCH_OFF' }]);
  });

  it('refuses without a fresh identity check', async () => {
    const { status, body } = await answer(await post({ on: true }, null));

    expect(status).toBe(401);
    expect(body.code).toBe('STEP_UP_REQUIRED');
    expect(mockRedisStore.has('ub:kill')).toBe(false);
    expect(mockAudit).toEqual([]);
  });

  it('takes a proof once', async () => {
    const proof = token();
    await post({ on: true }, proof);

    const { status } = await answer(await post({ on: false }, proof));

    expect(status).toBe(401);
    expect(mockRedisStore.get('ub:kill')).toBe('1');
    expect(mockAudit).toHaveLength(1);
  });

  it.each([
    ['no value', {}],
    ['a value that is not true or false', { on: 'yes' }],
    ['an extra field', { on: true, mode: 'off' }],
    ['a body that is not JSON', 'nonsense'],
  ])('refuses %s', async (_name, body) => {
    expect((await post(body)).status).toBe(400);
    expect(mockAudit).toEqual([]);
  });

  it('keeps no audit row when Redis refuses the write', async () => {
    mockWriteFails = true;

    const { status, body } = await answer(await post({ on: true }));

    expect(status).toBe(503);
    expect(body).toMatchObject({
      state: 'unknown',
      code: 'KILL_SWITCH_UNAVAILABLE',
    });
    expect(mockAudit).toEqual([]);
  });

  it('does not queue a write on a client that lost its server', async () => {
    mockRedis.status = 'reconnecting';

    const { status } = await answer(await post({ on: true }));

    expect(status).toBe(503);
    expect(mockRedis.set).not.toHaveBeenCalledWith('ub:kill', '1');
    expect(mockAudit).toEqual([]);
  });

  it('leaves Redis alone when the audit row cannot be written', async () => {
    mockAuditFails = true;

    const { status } = await answer(await post({ on: true }));

    expect(status).toBe(500);
    expect(mockRedisStore.has('ub:kill')).toBe(false);
  });

  it('refuses a caller who is not a confirmed admin', async () => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('No', 'ADMIN_2FA_REQUIRED', 403)
    );

    expect((await post({ on: true })).status).toBe(403);
    expect(mockAudit).toEqual([]);
  });
});
