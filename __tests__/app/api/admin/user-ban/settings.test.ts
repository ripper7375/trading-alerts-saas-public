/**
 * @jest-environment node
 */
/**
 * GET and PUT /api/admin/user-ban/settings (order UB-3, section 5.4). Only the settings something
 * reads today can be changed (K7); a change needs a fresh authenticator check, spent here; each
 * changed row is written with its history row in one transaction.
 */

import { NextRequest } from 'next/server';

const mockRedisStore = new Map<string, string>();
let mockRedisDown = false;
const mockRedis = {
  status: 'ready',
  set: jest.fn(async (key: string, value: string, ...args: unknown[]) => {
    if (mockRedisDown) throw new Error('redis down');
    if (args.includes('NX') && mockRedisStore.has(key)) return null;
    mockRedisStore.set(key, value);
    return 'OK';
  }),
};

interface ConfigRow {
  key: string;
  value: string;
  valueType: string;
  category: string;
  updatedBy: string | null;
  updatedAt: Date;
}

interface Account {
  id: string;
  email: string;
  name: string | null;
  role: string;
  isActive: boolean;
  deletedAt: Date | null;
  twoFactorEnabled: boolean;
}

let mockRows: ConfigRow[] = [];
let mockHistory: Array<Record<string, unknown>> = [];
let mockAccounts: Account[] = [];
let mockHistoryFails = false;
let mockClock = 0;
const mockTransactions = jest.fn();

/** Applies a Prisma `where` of the shapes these queries use. */
function mockMatches(
  account: Account,
  where: Record<string, unknown>
): boolean {
  return Object.entries(where).every(([field, wanted]) => {
    const actual = account[field as keyof Account];
    if (
      wanted !== null &&
      typeof wanted === 'object' &&
      'in' in (wanted as object)
    ) {
      return (wanted as { in: unknown[] }).in.includes(actual);
    }
    return actual === wanted;
  });
}

const mockRead = async ({ where }: { where: { key: { in: string[] } } }) =>
  mockRows.filter((row) => where.key.in.includes(row.key));

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    systemConfig: {
      findMany: (args: { where: { key: { in: string[] } } }) => mockRead(args),
    },
    user: {
      findMany: async ({ where }: { where: Record<string, unknown> }) =>
        mockAccounts.filter((account) => mockMatches(account, where)),
    },
    // Writes are kept only when the whole callback succeeds.
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      mockTransactions();
      const rows = mockRows.map((row) => ({ ...row }));
      const history = [...mockHistory];
      const tx = {
        systemConfig: {
          findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
            rows.filter((row) => where.key.in.includes(row.key)),
          upsert: async ({
            where,
            create,
            update,
          }: {
            where: { key: string };
            create: ConfigRow;
            update: Partial<ConfigRow>;
          }) => {
            const found = rows.find((row) => row.key === where.key);
            const updatedAt = new Date(Date.UTC(2026, 11, 28, 0, ++mockClock));
            if (found) Object.assign(found, update, { updatedAt });
            else rows.push({ ...create, updatedAt });
          },
        },
        systemConfigHistory: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            if (mockHistoryFails) throw new Error('history not written');
            history.push(data);
          },
        },
      };
      const result = await run(tx);
      mockRows = rows;
      mockHistory = history;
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

import jwt from 'jsonwebtoken';

import { GET, PUT } from '@/app/api/admin/user-ban/settings/route';
import { AuthError } from '@/lib/auth/errors';
import { signUserBanStepUp } from '@/lib/auth/two-factor-token';

const SECRET = 'user-ban-settings-test-secret';
const APPROVALS = 'user_ban.terminate.required_approvals';
const ADMINS = 'user_ban.terminate.allowed_admin_ids';
const HOURS = 'user_ban.terminate.undo_hours';
const ALLOWLIST = 'user_ban.allowlist';

const account = (id: string, extra: Partial<Account> = {}): Account => ({
  id,
  email: `${id}@example.com`,
  name: `Name ${id}`,
  role: 'ADMIN',
  isActive: true,
  deletedAt: null,
  twoFactorEnabled: true,
  ...extra,
});

const row = (key: string, value: string): ConfigRow => ({
  key,
  value,
  valueType: 'json',
  category: 'user_ban',
  updatedBy: 'admin-1',
  updatedAt: new Date('2026-12-27T10:00:00.000Z'),
});

const days = (n: number): string =>
  new Date(Date.now() + n * 86_400_000).toISOString();

const token = (userId = 'admin-1'): string => signUserBanStepUp({ userId });

const get = () => GET();

const put = (body: unknown, stepUp: string | null = token()) =>
  PUT(
    new NextRequest('http://localhost/api/admin/user-ban/settings', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...(stepUp ? { 'X-UserBan-Step-Up': stepUp } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );

const change = (values: Record<string, unknown>) => ({
  reason: 'tuning the policy',
  expectedVersion: null,
  ...values,
});

const answer = async (response: Response) => ({
  status: response.status,
  body: await response.json(),
});

const nothingWritten = (): void => {
  expect(mockHistory).toEqual([]);
  expect(mockRows).toEqual([]);
};

const savedSecret = process.env['NEXTAUTH_SECRET'];

beforeEach(() => {
  jest.clearAllMocks();
  process.env['NEXTAUTH_SECRET'] = SECRET;
  mockRedisStore.clear();
  mockRedisDown = false;
  mockRedis.status = 'ready';
  mockRows = [];
  mockHistory = [];
  mockHistoryFails = false;
  mockClock = 0;
  mockAccounts = [
    account('admin-1'),
    account('admin-2'),
    account('admin-off', { isActive: false }),
    account('user-1', { role: 'USER', email: 'user1@example.com' }),
  ];
  mockRequireAdmin.mockResolvedValue({
    user: { id: 'admin-1', email: 'admin-1@example.com' },
  });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterAll(() => {
  process.env['NEXTAUTH_SECRET'] = savedSecret;
});

describe('the two billing settings (order UB-3e)', () => {
  it('writes them with their history rows', async () => {
    const { status, body } = await answer(
      await put(
        change({ renewalAlertHours: 48, billingOnTerminate: 'flag_only' })
      )
    );

    expect(status).toBe(200);
    expect(body.changed).toEqual([
      'user_ban.money.renewal_alert_hours',
      'user_ban.money.billing_on_terminate',
    ]);
  });
});

describe('the sign-in record switch (order UB-5a)', () => {
  const CAPTURE = 'user_ban.identity_capture';

  it('is off until it is stored', async () => {
    const { body } = await answer(await get());

    expect(body.identityCapture).toEqual({ value: false, source: 'default' });
  });

  it('is written with its history row', async () => {
    const { status, body } = await answer(
      await put(change({ identityCapture: true }))
    );

    expect(status).toBe(200);
    expect(body.changed).toEqual([CAPTURE]);
    expect(mockRows).toMatchObject([
      { key: CAPTURE, value: 'true', valueType: 'boolean' },
    ]);
    expect(mockHistory[0]).toMatchObject({
      configKey: CAPTURE,
      oldValue: '(unset)',
      newValue: 'true',
    });
  });

  it('refuses anything but true or false', async () => {
    const { status } = await answer(
      await put(change({ identityCapture: 'true' }))
    );

    expect(status).toBe(400);
    nothingWritten();
  });

  it('needs the fresh identity check like every other setting', async () => {
    const { status } = await answer(
      await put(change({ identityCapture: true }), null)
    );

    expect(status).toBeGreaterThanOrEqual(400);
    nothingWritten();
  });
});

describe('the sign-up guard setting (order UB-5b)', () => {
  const GUARD = 'user_ban.signup_guard';

  it('is off until it is stored', async () => {
    const { body } = await answer(await get());

    expect(body.signupGuard).toEqual({ value: 'off', source: 'default' });
  });

  it('is written with its history row', async () => {
    const { status, body } = await answer(
      await put(change({ signupGuard: 'shadow' }))
    );

    expect(status).toBe(200);
    expect(body.changed).toEqual([GUARD]);
    expect(mockRows).toMatchObject([
      { key: GUARD, value: 'shadow', valueType: 'string' },
    ]);
    expect(mockHistory[0]).toMatchObject({
      configKey: GUARD,
      newValue: 'shadow',
    });
  });

  it('refuses any other word', async () => {
    const { status } = await answer(await put(change({ signupGuard: 'on' })));

    expect(status).toBe(400);
    nothingWritten();
  });
});

describe('the detection mode (order UB-6a)', () => {
  const MODE = 'user_ban.mode';

  it.each(['shadow', 'off'])(
    'is set to %s with its history row',
    async (mode) => {
      mockRows = [row(MODE, mode === 'off' ? 'shadow' : 'off')];
      const expectedVersion = mockRows[0]!.updatedAt.toISOString();

      const { status, body } = await answer(
        await put(change({ mode, expectedVersion }))
      );

      expect(status).toBe(200);
      expect(body.changed).toEqual([MODE]);
      expect(mockRows).toMatchObject([{ key: MODE, value: mode }]);
      expect(mockHistory[0]).toMatchObject({
        configKey: MODE,
        newValue: mode,
        changedBy: 'admin-1@example.com',
        reason: 'tuning the policy',
      });
    }
  );

  it.each(['enforce_critical', 'enforce', 'on', ''])(
    'cannot be set to "%s"',
    async (mode) => {
      const { status } = await answer(await put(change({ mode })));

      expect(status).toBe(400);
      nothingWritten();
    }
  );

  it('needs the fresh identity check like every other setting', async () => {
    const { status } = await answer(
      await put(change({ mode: 'shadow' }), null)
    );

    expect(status).toBeGreaterThanOrEqual(400);
    nothingWritten();
  });

  it('shows a stored enforcing mode as it is', async () => {
    mockRows = [row(MODE, 'enforce')];

    const { body } = await answer(await get());

    expect(body.mode).toEqual({ value: 'enforce', source: 'stored' });
  });
});

describe('GET settings', () => {
  it('answers the registry defaults when no row is stored, and no-store', async () => {
    const response = await get();

    expect(response.headers.get('cache-control')).toBe('no-store');
    const { body } = await answer(response);
    expect(body).toMatchObject({
      mode: { value: 'off', source: 'default' },
      requiredApprovals: { value: 1, source: 'default' },
      allowedAdminIds: { value: [], source: 'default' },
      undoHours: { value: 24, source: 'default' },
      renewalAlertHours: { value: 72, source: 'default' },
      billingOnTerminate: {
        value: 'cancel_after_undo_window',
        source: 'default',
      },
      allowlist: { entries: [], otherEntries: 0, source: 'default' },
      currentAdminId: 'admin-1',
      version: null,
    });
    expect(body.admins.map((a: { id: string }) => a.id)).toEqual([
      'admin-1',
      'admin-2',
    ]);
  });

  it('reads no other user_ban row', async () => {
    mockRows = [
      row('user_ban.rule.UB-INJ-001.params', '{"note":"secret-bait"}'),
    ];

    const { body } = await answer(await get());

    expect(JSON.stringify(body)).not.toContain('secret-bait');
  });

  it('says when a stored value is invalid and the default is used', async () => {
    mockRows = [row(APPROVALS, '7'), row(HOURS, '48')];

    const { body } = await answer(await get());

    expect(body.requiredApprovals).toEqual({ value: 1, source: 'invalid' });
    expect(body.undoHours).toEqual({ value: 48, source: 'stored' });
    expect(body.version).toBe('2026-12-27T10:00:00.000Z');
  });

  it('shows who each allow-list entry names, and counts the other kinds', async () => {
    mockRows = [
      row(
        ALLOWLIST,
        JSON.stringify([
          {
            kind: 'user',
            value: 'user-1',
            reason: 'pentest',
            expiresAt: days(3),
          },
          {
            kind: 'user',
            value: 'nobody',
            reason: 'typo',
            expiresAt: days(-1),
          },
          {
            kind: 'cidr',
            value: '203.0.113.0/24',
            reason: 'office',
            expiresAt: days(3),
          },
        ])
      ),
    ];

    const { body } = await answer(await get());

    expect(body.allowlist.entries).toMatchObject([
      { userId: 'user-1', email: 'user1@example.com', expired: false },
      { userId: 'nobody', email: null, expired: true },
    ]);
    expect(body.allowlist.otherEntries).toBe(1);
  });

  it('says which administrators have a second factor', async () => {
    mockAccounts[1] = account('admin-2', { twoFactorEnabled: false });

    const { body } = await answer(await get());

    expect(body.admins).toEqual([
      expect.objectContaining({ id: 'admin-1', twoFactorEnabled: true }),
      expect.objectContaining({ id: 'admin-2', twoFactorEnabled: false }),
    ]);
  });

  it('refuses a caller who is not a confirmed admin', async () => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('No', 'ADMIN_MFA_REQUIRED', 403)
    );

    const { status, body } = await answer(await get());

    expect(status).toBe(403);
    expect(body.code).toBe('ADMIN_MFA_REQUIRED');
  });
});

describe('PUT settings', () => {
  it('writes each changed row with a history row, in one transaction', async () => {
    const response = await put(
      change({ undoHours: 48, requiredApprovals: 2, allowedAdminIds: [] })
    );

    const { status, body } = await answer(response);
    expect(status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockTransactions).toHaveBeenCalledTimes(1);
    expect(mockRows).toMatchObject([
      {
        key: APPROVALS,
        value: '2',
        valueType: 'number',
        category: 'user_ban',
        updatedBy: 'admin-1',
      },
      { key: ADMINS, value: '[]', valueType: 'json', category: 'user_ban' },
      { key: HOURS, value: '48', valueType: 'number', category: 'user_ban' },
    ]);
    expect(mockHistory).toHaveLength(3);
    expect(mockHistory[2]).toEqual({
      configKey: HOURS,
      oldValue: '(unset)',
      newValue: '48',
      changedBy: 'admin-1@example.com',
      reason: 'tuning the policy',
    });
    expect(body.changed).toEqual([APPROVALS, ADMINS, HOURS]);
    expect(body.version).toBe(mockRows[2]!.updatedAt.toISOString());
  });

  it('writes nothing for a value that is already stored', async () => {
    mockRows = [row(HOURS, '48')];

    const { body } = await answer(
      await put({
        reason: 'no change',
        expectedVersion: '2026-12-27T10:00:00.000Z',
        undoHours: 48,
      })
    );

    expect(body.changed).toEqual([]);
    expect(mockHistory).toEqual([]);
  });

  it('keeps nothing when the history cannot be written', async () => {
    mockHistoryFails = true;

    const { status } = await answer(await put(change({ undoHours: 48 })));

    expect(status).toBe(500);
    nothingWritten();
  });

  it.each([
    ['a money key', { billingOnBan: 'pause_collection' }],
    [
      'a billing choice that is not built',
      { billingOnTerminate: 'cancel_now' },
    ],
    ['the mode', { mode: 'enforce' }],
    ['a full registry key', { 'user_ban.money.billing_on_ban': 'flag_only' }],
    ['an unknown key', { thresholdsBan: 1 }],
  ])('refuses %s', async (_name, values) => {
    const { status, body } = await answer(
      await put(change({ undoHours: 48, ...values }))
    );

    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_INPUT');
    nothingWritten();
  });

  it.each([
    ['nothing to change', change({})],
    ['no reason', { expectedVersion: null, undoHours: 48 }],
    ['a blank reason', { reason: '  ', expectedVersion: null, undoHours: 48 }],
    ['no version', { reason: 'tuning', undoHours: 48 }],
    ['a body that is not JSON', 'nonsense'],
  ])('refuses %s', async (_name, body) => {
    const { status } = await answer(await put(body));

    expect(status).toBe(400);
    nothingWritten();
  });

  it.each([
    ['a number out of range', { undoHours: 9999 }],
    ['three approvals', { requiredApprovals: 3 }],
  ])('refuses %s without echoing it', async (_name, values) => {
    const { status, body } = await answer(await put(change(values)));

    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_VALUE');
    expect(JSON.stringify(body)).not.toMatch(/9999|\b3\b/);
    nothingWritten();
  });

  it('refuses an admin list without the acting admin', async () => {
    const { status, body } = await answer(
      await put(change({ allowedAdminIds: ['admin-2'] }))
    );

    expect(status).toBe(400);
    expect(body.code).toBe('ADMIN_LIST_WITHOUT_SELF');
    nothingWritten();
  });

  it.each(['user-1', 'admin-off', 'nobody'])(
    'refuses an admin list with %s, without echoing it',
    async (id) => {
      const { status, body } = await answer(
        await put(change({ allowedAdminIds: ['admin-1', id] }))
      );

      expect(status).toBe(400);
      expect(body.code).toBe('ADMIN_LIST_NOT_ADMIN');
      expect(JSON.stringify(body)).not.toContain(id);
      nothingWritten();
    }
  );

  it('accepts an admin list with the acting admin, without duplicates', async () => {
    const { status } = await answer(
      await put(change({ allowedAdminIds: ['admin-1', 'admin-2', 'admin-2'] }))
    );

    expect(status).toBe(200);
    expect(mockRows[0]!.value).toBe('["admin-1","admin-2"]');
  });

  it('stores user entries of the allow-list and keeps the other kinds', async () => {
    const cidr = {
      kind: 'cidr',
      value: '203.0.113.0/24',
      reason: 'office',
      expiresAt: days(3),
    };
    const expired = {
      kind: 'device',
      value: 'did-1',
      reason: 'old',
      expiresAt: days(-1),
    };
    mockRows = [row(ALLOWLIST, JSON.stringify([cidr, expired]))];
    const expiresAt = days(7);

    const { status } = await answer(
      await put({
        reason: 'pentest window',
        expectedVersion: '2026-12-27T10:00:00.000Z',
        allowlist: [{ userId: 'user-1', reason: 'pentest', expiresAt }],
      })
    );

    expect(status).toBe(200);
    expect(JSON.parse(mockRows[0]!.value)).toEqual([
      cidr,
      { kind: 'user', value: 'user-1', reason: 'pentest', expiresAt },
    ]);
  });

  it.each([
    ['more than 30 days ahead', days(31)],
    ['already past', days(-1)],
  ])('refuses an allow-list entry %s', async (_name, expiresAt) => {
    const { status, body } = await answer(
      await put(
        change({
          allowlist: [{ userId: 'user-1', reason: 'pentest', expiresAt }],
        })
      )
    );

    expect(status).toBe(400);
    expect(body.code).toBe('ALLOWLIST_EXPIRY');
    nothingWritten();
  });

  it.each([
    ['an unknown field', { kind: 'cidr' }],
    ['no reason', { reason: '' }],
    ['no id', { userId: '' }],
  ])('refuses an allow-list entry with %s', async (_name, extra) => {
    const entry = {
      userId: 'user-1',
      reason: 'pentest',
      expiresAt: days(3),
      ...extra,
    };

    const { status } = await answer(await put(change({ allowlist: [entry] })));

    expect(status).toBe(400);
    nothingWritten();
  });

  it('answers 409 when the settings changed since they were read', async () => {
    mockRows = [row(HOURS, '48')];

    const { status, body } = await answer(await put(change({ undoHours: 12 })));

    expect(status).toBe(409);
    expect(body.code).toBe('SETTINGS_STALE');
    expect(mockRows[0]!.value).toBe('48');
  });
});

describe('the step-up of PUT settings', () => {
  const body = change({ undoHours: 48 });

  const forged = (claims: object, secret = SECRET): string =>
    jwt.sign(
      {
        purpose: 'user_ban_stepup',
        jti: 'jti-1',
        sub: 'admin-1',
        iss: 'davintrade-2fa',
        aud: 'operation-service:user-ban',
        ...claims,
      },
      secret,
      { algorithm: 'HS256', expiresIn: 120 }
    );

  it('refuses without the header', async () => {
    const result = await answer(await put(body, null));

    expect(result.status).toBe(401);
    expect(result.body.code).toBe('STEP_UP_REQUIRED');
    nothingWritten();
  });

  it.each([
    ['not a token', 'nonsense'],
    ['another secret', forged({}, 'another-secret')],
    ['another purpose', forged({ purpose: 'payout_stepup' })],
    ['another audience', forged({ aud: 'money-service:payout-approval' })],
    ['another issuer', forged({ iss: 'someone-else' })],
    ['another admin', token('admin-2')],
    ['no jti', forged({ jti: '' })],
    [
      'a longer life',
      jwt.sign({ purpose: 'user_ban_stepup', jti: 'jti-2' }, SECRET, {
        algorithm: 'HS256',
        expiresIn: 3600,
        issuer: 'davintrade-2fa',
        audience: 'operation-service:user-ban',
        subject: 'admin-1',
      }),
    ],
  ])('refuses %s', async (_name, stepUp) => {
    const result = await answer(await put(body, stepUp));

    expect(result.status).toBe(401);
    expect(result.body.code).toBe('STEP_UP_REQUIRED');
    nothingWritten();
  });

  it('is good once, and marks the key the service marks', async () => {
    const proof = token();
    const { jti } = jwt.decode(proof) as { jti: string };
    expect((await put(body, proof)).status).toBe(200);
    expect(mockRedis.set).toHaveBeenCalledWith(
      `userban-stepup:used:${jti}`,
      '1',
      'EX',
      300,
      'NX'
    );

    const second = await answer(
      await put({ ...body, undoHours: 12, expectedVersion: null }, proof)
    );

    expect(second.status).toBe(401);
    expect(mockRows[0]!.value).toBe('48');
  });

  it('answers 503 when the token cannot be marked used', async () => {
    mockRedisDown = true;

    const result = await answer(await put(body));

    expect(result.status).toBe(503);
    expect(result.body.code).toBe('STEP_UP_UNAVAILABLE');
    nothingWritten();
  });

  it('is not spent on a request that is refused', async () => {
    const proof = token();
    expect((await put(change({ undoHours: 9999 }), proof)).status).toBe(400);

    expect((await put(body, proof)).status).toBe(200);
  });
});

describe('the decoy list (order UB-7d1)', () => {
  const DECOYS = 'user_ban.decoy_paths';

  it('is empty until it is stored', async () => {
    const { body } = await answer(await get());

    expect(body.decoyPaths).toEqual({ value: [], source: 'default' });
  });

  it('is written once per path, with its history row', async () => {
    const { status, body } = await answer(
      await put(change({ decoyPaths: ['/api/old-export', '/api/old-export'] }))
    );

    expect(status).toBe(200);
    expect(body.changed).toEqual([DECOYS]);
    expect(mockRows).toMatchObject([
      { key: DECOYS, value: '["/api/old-export"]', valueType: 'json' },
    ]);
    expect(mockHistory[0]).toMatchObject({ configKey: DECOYS });
  });

  it.each([
    '/admin/export',
    'api/export',
    'https://example.com/api/export',
    '/api/',
    '/api/export?all=1',
    '/api/two words',
  ])('refuses %s', async (path) => {
    const { status, body } = await answer(
      await put(change({ decoyPaths: ['/api/old-export', path] }))
    );

    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_VALUE');
    nothingWritten();
  });

  it('needs a fresh identity check', async () => {
    const { status, body } = await answer(
      await put(change({ decoyPaths: ['/api/old-export'] }), null)
    );

    expect(status).toBe(401);
    expect(body.code).toBe('STEP_UP_REQUIRED');
    nothingWritten();
  });
});
