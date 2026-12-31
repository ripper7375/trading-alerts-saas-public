/**
 * @jest-environment node
 */
/**
 * The record of the browser an account signs up or signs in with (order UB-5a): written only while
 * `user_ban.identity_capture` is on, as keyed hashes, and never at the cost of the sign-in.
 *
 * @module __tests__/lib/identity/record.test
 */

import { parseKeyring } from '@trading-alerts/types/user-ban-server';

interface RecordRow {
  didHash: string;
  kid: string;
  [field: string]: unknown;
}
interface LinkRow {
  didHash: string;
  userId: string;
  kind: string;
  [field: string]: unknown;
}

const mockRecords = new Map<string, RecordRow>();
const mockLinks = new Map<string, LinkRow>();
let mockSetting: string | null = 'true';
let mockDbDown = false;
const mockWrites: unknown[] = [];

function mockGuard(): void {
  if (mockDbDown) throw new Error('db down');
}

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    systemConfig: {
      findUnique: async () => {
        mockGuard();
        return mockSetting === null ? null : { value: mockSetting };
      },
    },
    deviceRecord: {
      findFirst: async ({
        where,
      }: {
        where: { didHash: { in: string[] } };
      }) => {
        mockGuard();
        for (const hash of where.didHash.in) {
          const row = mockRecords.get(hash);
          if (row) return { didHash: row.didHash, kid: row.kid };
        }
        return null;
      },
      upsert: async (args: {
        where: { didHash: string };
        create: RecordRow;
        update: Record<string, unknown>;
      }) => {
        mockGuard();
        mockWrites.push(args);
        const row = mockRecords.get(args.where.didHash);
        mockRecords.set(
          args.where.didHash,
          row ? { ...row, ...args.update } : { ...args.create }
        );
      },
    },
    deviceUserLink: {
      upsert: async (args: {
        where: { didHash_userId: { didHash: string; userId: string } };
        create: LinkRow;
        update: Record<string, unknown>;
      }) => {
        mockGuard();
        mockWrites.push(args);
        const { didHash, userId } = args.where.didHash_userId;
        const key = `${didHash}|${userId}`;
        const row = mockLinks.get(key);
        mockLinks.set(
          key,
          row ? { ...row, ...args.update } : { ...args.create }
        );
      },
    },
  },
}));

const mockAfter = jest.fn();
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (work: () => unknown) => mockAfter(work),
}));

let mockCookies: Record<string, string> = {};
let mockHeaders: Record<string, string> = {};
jest.mock('next/headers', () => ({
  __esModule: true,
  cookies: jest.fn(async () => ({
    get: (name: string) =>
      name in mockCookies ? { name, value: mockCookies[name] } : undefined,
  })),
  headers: jest.fn(async () => ({
    get: (name: string) => mockHeaders[name.toLowerCase()] ?? null,
  })),
}));

import {
  DEVICE_COOKIE_NAME,
  DIGEST_COOKIE_NAME,
  newDeviceId,
} from '@/lib/identity/device-cookies';
import { recordIdentity, scheduleIdentityRecord } from '@/lib/identity/record';

const key = (fill: number): string => Buffer.alloc(32, fill).toString('base64');
const ONE_KEY = JSON.stringify({ active: 'k1', keys: { k1: key(1) } });
const ROTATED = JSON.stringify({
  active: 'k2',
  keys: { k1: key(1), k2: key(2) },
});

const DIGEST = 'ab'.repeat(32);
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const IP = '203.0.113.7';

const ring = () => parseKeyring(process.env);

function input(over: Partial<Parameters<typeof recordIdentity>[0]> = {}) {
  return {
    userId: 'user-1',
    kind: 'LOGIN' as const,
    deviceCookie: undefined as string | undefined,
    digestCookie: undefined as string | undefined,
    userAgent: USER_AGENT as string | null,
    ip: IP as string | null,
    ...over,
  };
}

const onlyRecord = (): RecordRow => [...mockRecords.values()][0]!;
const onlyLink = (): LinkRow => [...mockLinks.values()][0]!;

let deviceId: string;
let deviceCookie: string;
let digestCookie: string;

beforeEach(() => {
  process.env['UB_KEYRING'] = ONE_KEY;
  mockRecords.clear();
  mockLinks.clear();
  mockWrites.length = 0;
  mockSetting = 'true';
  mockDbDown = false;
  mockCookies = {};
  mockHeaders = {};
  mockAfter.mockReset();
  deviceId = newDeviceId();
  deviceCookie = ring().signCookieValue(deviceId);
  digestCookie = ring().signCookieValue(DIGEST);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  delete process.env['UB_KEYRING'];
  jest.restoreAllMocks();
});

describe('recordIdentity', () => {
  it('writes the device and its link to the account', async () => {
    await recordIdentity(input({ kind: 'SIGNUP', deviceCookie, digestCookie }));

    const record = onlyRecord();
    expect(record.didHash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.kid).toBe('k1');
    expect(record.fpHash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.uaHash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.osFamily).toBe('windows');
    expect(record.browser).toBe('chrome');

    const link = onlyLink();
    expect(link).toMatchObject({
      didHash: record.didHash,
      userId: 'user-1',
      kid: 'k1',
      kind: 'SIGNUP',
    });
    expect(link.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('stores no raw identifier', async () => {
    await recordIdentity(input({ deviceCookie, digestCookie }));

    const written = JSON.stringify(mockWrites);
    expect(mockWrites).toHaveLength(2);
    for (const raw of [deviceId, deviceCookie, DIGEST, USER_AGENT, IP]) {
      expect(written).not.toContain(raw);
    }
  });

  it('keys each value apart, so equal text never gives an equal hash', async () => {
    await recordIdentity(input({ deviceCookie, digestCookie, userAgent: IP }));

    const record = onlyRecord();
    const link = onlyLink();
    expect(record.uaHash).not.toBe(link.ipHash);
    expect(record.didHash).not.toBe(ring().hmacIdentifier(deviceId).hash);
  });

  it('keeps the first kind and the first record when the account returns', async () => {
    await recordIdentity(input({ kind: 'SIGNUP', deviceCookie, digestCookie }));
    await recordIdentity(input({ kind: 'LOGIN', deviceCookie }));

    expect(mockRecords.size).toBe(1);
    expect(mockLinks.size).toBe(1);
    expect(onlyLink().kind).toBe('SIGNUP');
    // No digest the second time: the stored one stays.
    expect(onlyRecord().fpHash).toMatch(/^[0-9a-f]{64}$/);
    expect(onlyRecord().lastSeenAt).toBeInstanceOf(Date);
  });

  it('links a second account to the same device', async () => {
    await recordIdentity(input({ deviceCookie }));
    await recordIdentity(input({ userId: 'user-2', deviceCookie }));

    expect(mockRecords.size).toBe(1);
    expect(mockLinks.size).toBe(2);
  });

  it('goes on with the stored row after the key is rotated', async () => {
    await recordIdentity(input({ deviceCookie, digestCookie }));
    const before = { ...onlyRecord() };

    process.env['UB_KEYRING'] = ROTATED;
    await recordIdentity(input({ deviceCookie, digestCookie }));

    expect(mockRecords.size).toBe(1);
    expect(onlyRecord()).toMatchObject({
      didHash: before.didHash,
      kid: 'k1',
      fpHash: before.fpHash,
    });
    expect(onlyLink().kid).toBe('k1');
  });

  it('writes the address hash only when there is a trusted address', async () => {
    await recordIdentity(input({ deviceCookie, ip: null }));

    expect(onlyLink().ipHash).toBeUndefined();
  });

  it.each([
    ['is off', 'false'],
    ['has no row', null],
    ['holds nonsense', 'yes please'],
  ])('writes nothing while the setting %s', async (_name, value) => {
    mockSetting = value;

    await recordIdentity(input({ deviceCookie, digestCookie }));

    expect(mockWrites).toHaveLength(0);
  });

  it.each([
    ['there is no cookie', () => undefined],
    ['the cookie is forged', () => `${newDeviceId()}.k1.notTheMac`],
    ['the cookie is another kind', () => digestCookie],
  ])('writes nothing when %s', async (_name, cookie) => {
    await recordIdentity(input({ deviceCookie: cookie() }));

    expect(mockWrites).toHaveLength(0);
  });

  it('ignores a digest cookie that is not signed', async () => {
    await recordIdentity(
      input({ deviceCookie, digestCookie: `${DIGEST}.k1.notTheMac` })
    );

    expect(onlyRecord().fpHash).toBeUndefined();
  });

  it('never throws, and writes nothing, without a key ring', async () => {
    delete process.env['UB_KEYRING'];

    await expect(
      recordIdentity(input({ deviceCookie }))
    ).resolves.toBeUndefined();
    expect(mockWrites).toHaveLength(0);
  });

  it('never throws when the database is down', async () => {
    mockDbDown = true;

    await expect(
      recordIdentity(input({ deviceCookie }))
    ).resolves.toBeUndefined();
  });

  it('logs no value when a write fails', async () => {
    const warn = jest.spyOn(console, 'warn');
    const { prisma } = jest.requireMock('@/lib/db/prisma');
    const upsert = jest
      .spyOn(prisma.deviceRecord, 'upsert')
      .mockRejectedValue(new Error(`bad value ${deviceId}`));

    await recordIdentity(input({ deviceCookie }));

    expect(upsert).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(deviceId);
  });
});

describe('scheduleIdentityRecord', () => {
  const run = async (): Promise<void> => {
    for (const [work] of mockAfter.mock.calls) await work();
  };

  beforeEach(() => {
    mockHeaders = {
      'user-agent': USER_AGENT,
      'x-vercel-forwarded-for': IP,
    };
    mockCookies = {
      [DEVICE_COOKIE_NAME]: deviceCookie,
      [DIGEST_COOKIE_NAME]: digestCookie,
    };
  });

  it('reads the request now and writes after the response', async () => {
    await scheduleIdentityRecord('user-1', 'LOGIN');

    expect(mockAfter).toHaveBeenCalledTimes(1);
    expect(mockWrites).toHaveLength(0);

    // The request is over by the time the work runs.
    mockCookies = {};
    mockHeaders = {};
    await run();

    expect(onlyRecord().fpHash).toBeDefined();
    expect(onlyLink().ipHash).toBeDefined();
  });

  it('does not use an address the platform did not vouch for', async () => {
    mockHeaders = { 'user-agent': USER_AGENT, 'x-forwarded-for': '10.0.0.1' };

    await scheduleIdentityRecord('user-1', 'LOGIN');
    await run();

    expect(onlyLink().ipHash).toBeUndefined();
  });

  it('does nothing at all for a browser without the cookie', async () => {
    mockCookies = {};

    await scheduleIdentityRecord('user-1', 'LOGIN');

    expect(mockAfter).not.toHaveBeenCalled();
  });

  it('never throws when the request cannot be read', async () => {
    const { cookies } = jest.requireMock('next/headers');
    cookies.mockRejectedValueOnce(new Error('outside a request'));

    await expect(
      scheduleIdentityRecord('user-1', 'LOGIN')
    ).resolves.toBeUndefined();
    expect(mockAfter).not.toHaveBeenCalled();
  });

  it('never throws when the work cannot be scheduled', async () => {
    mockAfter.mockImplementation(() => {
      throw new Error('no request scope');
    });

    await expect(
      scheduleIdentityRecord('user-1', 'LOGIN')
    ).resolves.toBeUndefined();
  });
});
