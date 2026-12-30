/**
 * @jest-environment node
 */

/**
 * GET / PATCH /api/admin/settings/sample-codes (M1): admin only, sources and version, a required
 * reason, optimistic concurrency and a SystemConfigHistory row for every change. The database is
 * a small in-memory stand-in so that the route's own reads and writes are exercised.
 */

interface Row {
  key: string;
  value: string;
  valueType?: string;
  category?: string;
  updatedBy: string | null;
  updatedAt: Date;
}

const mockRows = new Map<string, Row>();
const mockHistory: Array<Record<string, unknown>> = [];
let mockClock = 0;

const mockSystemConfig = {
  findMany: jest.fn(async () => [...mockRows.values()]),
  upsert: jest.fn(
    async ({
      where,
      create,
      update,
    }: {
      where: { key: string };
      create: Omit<Row, 'updatedAt'>;
      update: Partial<Row>;
    }) => {
      mockClock += 1;
      const updatedAt = new Date(Date.UTC(2026, 11, 22, 0, 0, mockClock));
      const existing = mockRows.get(where.key);
      mockRows.set(
        where.key,
        existing
          ? { ...existing, ...update, updatedAt }
          : { ...create, updatedAt }
      );
    }
  ),
};
const mockSystemConfigHistory = {
  findMany: jest.fn(async () =>
    mockHistory.map((h, i) => ({
      ...h,
      id: `h-${i}`,
      changedAt: new Date('2026-12-22T00:00:00.000Z'),
    }))
  ),
  create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
    mockHistory.push(data);
  }),
};
const mockDb = {
  systemConfig: mockSystemConfig,
  systemConfigHistory: mockSystemConfigHistory,
};

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  // a getter: jest.mock is hoisted above the declaration of mockDb
  get prisma() {
    return {
      ...mockDb,
      $transaction: async (fn: (tx: unknown) => unknown) => fn(mockDb),
    };
  },
}));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));

import { NextRequest } from 'next/server';

import { GET, PATCH } from '@/app/api/admin/settings/sample-codes/route';
import { AuthError } from '@/lib/auth/errors';

const URL_ = 'https://app.example.com/api/admin/settings/sample-codes';
const get = () => GET(new NextRequest(URL_));
const patch = (body: unknown) =>
  PATCH(
    new NextRequest(URL_, {
      method: 'PATCH',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    })
  );

const REASON = 'campaign for December';

beforeEach(() => {
  jest.clearAllMocks();
  mockRows.clear();
  mockHistory.length = 0;
  mockClock = 0;
  mockRequireAdmin.mockResolvedValue({
    user: { id: 'admin-1', email: 'admin@example.com' },
  });
  delete process.env['SAMPLE_CODE_PROGRAM_ENABLED'];
});

describe('access', () => {
  it.each([
    ['GET', () => get()],
    [
      'PATCH',
      () => patch({ trialDays: 9, reason: REASON, expectedVersion: null }),
    ],
  ])('%s needs an admin and reads nothing without one', async (_m, call) => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('Admin access required', 'FORBIDDEN', 403)
    );
    const response = await call();
    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockSystemConfig.findMany).not.toHaveBeenCalled();
    expect(mockSystemConfig.upsert).not.toHaveBeenCalled();
  });
});

describe('GET', () => {
  it('returns every setting with source, bounds, version and history', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(Object.keys(body.settings)).toHaveLength(16);
    expect(body.settings.trialAbuseMode).toMatchObject({
      key: 'trial_abuse.mode',
      valueType: 'string',
      options: ['off', 'shadow', 'enforce'],
      value: 'off',
      source: 'default',
    });
    expect(body.settings.trialAbuseSuccessionDays).toMatchObject({
      key: 'trial_abuse.succession_days',
      value: 14,
      min: 0,
      max: 90,
    });
    expect(body.settings.trialAbuseMaxClusterSize).toMatchObject({
      key: 'trial_abuse.max_cluster_size',
      value: 50,
      min: 2,
      max: 500,
    });
    expect(body.settings.trialAbuseMinBanClusterSize).toMatchObject({
      key: 'trial_abuse.min_ban_cluster_size',
      value: 3,
      min: 3,
    });
    expect(body.settings.trialAbuseMaxActionsPerDay).toMatchObject({
      key: 'trial_abuse.max_actions_per_day',
      value: 5,
      max: 5,
    });
    expect(body.settings.linkCheckEnabled).toMatchObject({
      key: 'sample_code_link_check_enabled',
      value: false,
      source: 'default',
    });
    expect(body.settings.linkCheckEnforce).toMatchObject({
      key: 'sample_code_link_check_enforce',
      value: false,
      source: 'default',
    });
    expect(body.settings.linkCheckExemptUserIds).toMatchObject({
      key: 'sample_code_link_check_exempt_user_ids',
      valueType: 'string',
      value: '',
      source: 'default',
    });
    expect(body.settings.enabled).toMatchObject({
      key: 'sample_code_program_enabled',
      value: false,
      source: 'default',
    });
    expect(body.settings.trialDays).toMatchObject({
      value: 7,
      source: 'default',
      min: 1,
      max: 30,
    });
    expect(body.version).toBeNull();
    expect(body.recentChanges).toEqual([]);
    expect(body.effective).toEqual({ enabled: false, envKillSwitch: false });
  });

  it('shows an invalid stored value and the env kill switch', async () => {
    mockRows.set('sample_code_program_enabled', {
      key: 'sample_code_program_enabled',
      value: 'true',
      updatedBy: 'admin-1',
      updatedAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    mockRows.set('sample_code_trial_days', {
      key: 'sample_code_trial_days',
      value: '99',
      updatedBy: 'admin-1',
      updatedAt: new Date('2026-12-21T00:00:00.000Z'),
    });
    process.env['SAMPLE_CODE_PROGRAM_ENABLED'] = 'false';
    const body = await (await get()).json();
    expect(body.settings.trialDays).toMatchObject({
      value: 7,
      source: 'invalid',
      invalidStoredValue: '99',
    });
    expect(body.effective).toEqual({ enabled: false, envKillSwitch: true });
    expect(body.version).toBe('2026-12-21T00:00:00.000Z');
  });
});

describe('PATCH', () => {
  it('writes each change with a history row carrying the reason', async () => {
    const response = await patch({
      enabled: true,
      trialDays: 14,
      reason: REASON,
      expectedVersion: null,
    });

    expect(response.status).toBe(200);
    expect(mockRows.get('sample_code_program_enabled')).toMatchObject({
      value: 'true',
      category: 'sample_code',
      valueType: 'boolean',
      updatedBy: 'admin-1',
    });
    expect(mockRows.get('sample_code_trial_days')?.value).toBe('14');
    expect(mockHistory).toEqual([
      {
        configKey: 'sample_code_program_enabled',
        oldValue: '(unset)',
        newValue: 'true',
        changedBy: 'admin@example.com',
        reason: REASON,
      },
      {
        configKey: 'sample_code_trial_days',
        oldValue: '(unset)',
        newValue: '14',
        changedBy: 'admin@example.com',
        reason: REASON,
      },
    ]);
    const body = await response.json();
    expect(body.version).toBe(
      mockRows.get('sample_code_trial_days')!.updatedAt.toISOString()
    );
    expect(body.effective.enabled).toBe(true);
  });

  it('stores the exempt user list as one normalised string, with its history', async () => {
    const response = await patch({
      linkCheckExemptUserIds: ' cm1abc,\ncm2def cm1abc ',
      reason: REASON,
      expectedVersion: null,
    });

    expect(response.status).toBe(200);
    expect(
      mockRows.get('sample_code_link_check_exempt_user_ids')
    ).toMatchObject({
      value: 'cm1abc,cm2def',
      valueType: 'string',
      category: 'sample_code',
    });
    expect(mockHistory).toEqual([
      expect.objectContaining({
        configKey: 'sample_code_link_check_exempt_user_ids',
        oldValue: '(unset)',
        newValue: 'cm1abc,cm2def',
        reason: REASON,
      }),
    ]);
  });

  it('clears the exempt list with an empty string', async () => {
    await patch({
      linkCheckExemptUserIds: 'cm1abc',
      reason: REASON,
      expectedVersion: null,
    });
    const version = mockRows
      .get('sample_code_link_check_exempt_user_ids')!
      .updatedAt.toISOString();

    const response = await patch({
      linkCheckExemptUserIds: '',
      reason: REASON,
      expectedVersion: version,
    });

    expect(response.status).toBe(200);
    expect(mockRows.get('sample_code_link_check_exempt_user_ids')?.value).toBe(
      ''
    );
  });

  it('switches the two link check settings', async () => {
    const response = await patch({
      linkCheckEnabled: true,
      linkCheckEnforce: false,
      reason: REASON,
      expectedVersion: null,
    });

    expect(response.status).toBe(200);
    expect(mockRows.get('sample_code_link_check_enabled')?.value).toBe('true');
    expect(mockRows.get('sample_code_link_check_enforce')?.value).toBe('false');
  });

  it('switches the sample review to shadow, with its history', async () => {
    const response = await patch({
      trialAbuseMode: 'shadow',
      trialAbuseSuccessionDays: 21,
      trialAbuseMaxClusterSize: 30,
      reason: REASON,
      expectedVersion: null,
    });

    expect(response.status).toBe(200);
    expect(mockRows.get('trial_abuse.mode')).toMatchObject({
      value: 'shadow',
      valueType: 'string',
      category: 'sample_code',
      updatedBy: 'admin-1',
    });
    expect(mockRows.get('trial_abuse.succession_days')?.value).toBe('21');
    expect(mockRows.get('trial_abuse.max_cluster_size')?.value).toBe('30');
    expect(mockHistory).toContainEqual(
      expect.objectContaining({
        configKey: 'trial_abuse.mode',
        oldValue: '(unset)',
        newValue: 'shadow',
        reason: REASON,
      })
    );
  });

  it('writes nothing when the value does not change', async () => {
    await patch({ trialDays: 14, reason: REASON, expectedVersion: null });
    const version = mockRows
      .get('sample_code_trial_days')!
      .updatedAt.toISOString();
    mockHistory.length = 0;
    mockSystemConfig.upsert.mockClear();

    const response = await patch({
      trialDays: 14,
      reason: REASON,
      expectedVersion: version,
    });

    expect(response.status).toBe(200);
    expect(mockSystemConfig.upsert).not.toHaveBeenCalled();
    expect(mockHistory).toEqual([]);
  });

  it('refuses a stale version with 409 and changes nothing', async () => {
    await patch({ trialDays: 14, reason: REASON, expectedVersion: null });
    mockSystemConfig.upsert.mockClear();

    const response = await patch({
      trialDays: 21,
      reason: REASON,
      expectedVersion: null,
    });

    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe('SETTINGS_STALE');
    expect(mockSystemConfig.upsert).not.toHaveBeenCalled();
    expect(mockRows.get('sample_code_trial_days')?.value).toBe('14');
  });

  it.each([
    ['no reason', { trialDays: 9, expectedVersion: null }],
    ['a short reason', { trialDays: 9, reason: 'ok', expectedVersion: null }],
    ['no expectedVersion', { trialDays: 9, reason: REASON }],
    ['nothing to change', { reason: REASON, expectedVersion: null }],
    [
      'trialDays above 30',
      { trialDays: 31, reason: REASON, expectedVersion: null },
    ],
    ['a fraction', { ttlDays: 30.5, reason: REASON, expectedVersion: null }],
    [
      'a batch size of 0',
      { maxBatchSize: 0, reason: REASON, expectedVersion: null },
    ],
    [
      'a text switch',
      { enabled: 'true', reason: REASON, expectedVersion: null },
    ],
    [
      'an unknown key',
      { price: 1, trialDays: 9, reason: REASON, expectedVersion: null },
    ],
    [
      'an exempt list holding an e-mail address',
      {
        linkCheckExemptUserIds: 'someone@example.com',
        reason: REASON,
        expectedVersion: null,
      },
    ],
    [
      'an exempt list of 51 ids',
      {
        linkCheckExemptUserIds: Array.from(
          { length: 51 },
          (_, i) => `user${i}`
        ).join(','),
        reason: REASON,
        expectedVersion: null,
      },
    ],
    [
      'an exempt list that is not text',
      {
        linkCheckExemptUserIds: ['cm1abc'],
        reason: REASON,
        expectedVersion: null,
      },
    ],
    [
      'a review mode that does not exist',
      { trialAbuseMode: 'on', reason: REASON, expectedVersion: null },
    ],
    [
      'a ban size below three',
      { trialAbuseMinBanClusterSize: 2, reason: REASON, expectedVersion: null },
    ],
    [
      'a daily limit above five',
      { trialAbuseMaxActionsPerDay: 6, reason: REASON, expectedVersion: null },
    ],
    [
      'a window above the limit',
      { trialAbuseSuccessionDays: 91, reason: REASON, expectedVersion: null },
    ],
    [
      'a cluster cap of 1',
      { trialAbuseMaxClusterSize: 1, reason: REASON, expectedVersion: null },
    ],
    ['invalid JSON', '{'],
  ])('refuses %s', async (_label, body) => {
    const response = await patch(body);
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockSystemConfig.upsert).not.toHaveBeenCalled();
    expect(mockHistory).toEqual([]);
  });
});
