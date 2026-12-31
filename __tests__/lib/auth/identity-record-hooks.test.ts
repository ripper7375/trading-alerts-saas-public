/**
 * @jest-environment node
 */
/**
 * Order UB-5a: what the real `jwt` callback of `lib/auth/auth-options.ts` does about the record of
 * the browser. A sign-in asks for it once; a session read and a refused sign-in do not; and nothing
 * that goes wrong while recording can fail the sign-in.
 *
 * @module __tests__/lib/auth/identity-record-hooks.test
 */

import { parseKeyring } from '@trading-alerts/types/user-ban-server';

jest.mock('@/lib/security/sign-in-alerts', () => ({
  __esModule: true,
  SESSION_ENDED_COOKIE: 'dt-session-ended',
  scheduleSignInAlert: jest.fn(async () => undefined),
  describeDevice: () => 'device',
  markSessionEnded: jest.fn(async () => undefined),
}));

jest.mock('@/lib/auth/user-active', () => ({
  ...jest.requireActual('@/lib/auth/user-active'),
  getSessionState: jest.fn(async () => ({
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    role: 'USER',
    tier: 'FREE',
    twoFactorEnabled: false,
  })),
  getDeviceSessionState: jest.fn(async () => ({ isActive: true })),
  startSession: jest.fn(async () => 'sid-1'),
  enforceDeviceCap: jest.fn(async () => []),
  endSession: jest.fn(async () => undefined),
}));

jest.mock('@/lib/auth/appeal-ticket', () => ({
  clearAppealTicket: jest.fn(async () => undefined),
  issueAppealTicket: jest.fn(async () => undefined),
}));

const mockUserFindUnique = jest.fn();
const mockRecordUpsert = jest.fn();
const mockLinkUpsert = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    systemConfig: { findUnique: async () => ({ value: 'true' }) },
    deviceRecord: {
      findFirst: async () => null,
      upsert: (...a: unknown[]) => mockRecordUpsert(...a),
    },
    deviceUserLink: { upsert: (...a: unknown[]) => mockLinkUpsert(...a) },
  },
}));

jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: jest.fn(),
  default: (options: { id: string }) => ({ id: options.id, options }),
  decode: jest.fn(),
}));

let mockDeviceCookie: string | undefined;
jest.mock('next/headers', () => ({
  __esModule: true,
  headers: jest.fn(async () => ({ get: () => null })),
  cookies: jest.fn(async () => ({
    get: (name: string) =>
      name === 'dt_did' && mockDeviceCookie
        ? { name, value: mockDeviceCookie }
        : undefined,
  })),
}));

const mockAfter = jest.fn();
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (work: () => unknown) => mockAfter(work),
}));

import { authOptions } from '@/lib/auth/auth-options';
import { newDeviceId } from '@/lib/identity/device-cookies';

async function runJwt(
  extra: Record<string, unknown>,
  token: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const callback = authOptions.callbacks?.jwt;
  if (!callback) throw new Error('jwt callback missing');
  return (await callback({
    token,
    trigger: undefined,
    ...extra,
  } as never)) as never;
}

const signIn = { user: { id: 'user-1' }, account: { provider: 'google' } };

/** What was scheduled, run as the platform runs it: after the response. */
async function runScheduled(): Promise<void> {
  for (const [work] of mockAfter.mock.calls) await work();
}

beforeEach(() => {
  process.env['UB_KEYRING'] = JSON.stringify({
    active: 'k1',
    keys: { k1: Buffer.alloc(32, 3).toString('base64') },
  });
  mockDeviceCookie = parseKeyring(process.env).signCookieValue(newDeviceId());
  mockAfter.mockReset();
  mockRecordUpsert.mockReset().mockResolvedValue({});
  mockLinkUpsert.mockReset().mockResolvedValue({});
  mockUserFindUnique.mockReset().mockResolvedValue({
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice',
    image: null,
    tier: 'FREE',
    role: 'USER',
    isAffiliate: false,
    sessionVersion: 0,
  });
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  delete process.env['UB_KEYRING'];
  jest.restoreAllMocks();
});

const linkedKind = (): unknown => mockLinkUpsert.mock.calls[0]?.[0].create.kind;

describe('the browser record at sign-in', () => {
  it('is written for an OAuth sign-in, as a sign-in', async () => {
    const token = await runJwt({ ...signIn, trigger: 'signIn' });
    await runScheduled();

    expect(token.id).toBe('user-1');
    expect(mockRecordUpsert).toHaveBeenCalledTimes(1);
    expect(mockLinkUpsert).toHaveBeenCalledTimes(1);
    expect(linkedKind()).toBe('LOGIN');
  });

  it('is written for an OAuth sign-up, as a sign-up', async () => {
    await runJwt({ ...signIn, trigger: 'signUp' });
    await runScheduled();

    expect(linkedKind()).toBe('SIGNUP');
  });

  it('is written for a credentials sign-in', async () => {
    await runJwt({ user: { id: 'user-1' }, trigger: 'signIn' });
    await runScheduled();

    expect(linkedKind()).toBe('LOGIN');
  });

  it('is not written for an ordinary session read', async () => {
    await runJwt(
      {},
      {
        id: 'user-1',
        role: 'USER',
        tier: 'FREE',
        sessionVersion: 0,
        sid: 'sid-1',
      }
    );

    expect(mockAfter).not.toHaveBeenCalled();
  });

  it('is not written for a refused sign-in', async () => {
    mockUserFindUnique.mockRejectedValue(new Error('db down'));

    await expect(runJwt(signIn)).rejects.toThrow();
    expect(mockAfter).not.toHaveBeenCalled();
  });

  it('never fails the sign-in when the write fails', async () => {
    mockRecordUpsert.mockRejectedValue(new Error('db down'));

    const token = await runJwt(signIn);

    expect(token.id).toBe('user-1');
    await expect(runScheduled()).resolves.toBeUndefined();
  });

  it('never fails the sign-in when nothing can be scheduled', async () => {
    mockAfter.mockImplementation(() => {
      throw new Error('no request scope');
    });

    await expect(runJwt(signIn)).resolves.toMatchObject({ id: 'user-1' });
  });
});
