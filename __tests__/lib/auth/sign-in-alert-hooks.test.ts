/**
 * @jest-environment node
 */
/**
 * WS-21: what the real `jwt` callback of `lib/auth/auth-options.ts` does about
 *
 *  1. the sign-in alert: at an initial sign-in (a `user` is present) it hands the account to
 *     `scheduleSignInAlert`, once, and a failure there never fails the sign-in; an ordinary
 *     session read (no `user`) raises nothing. WS-22: the devices the two-device limit signed
 *     out are handed over with it, each as a readable name;
 *  2. the "you were signed out" notice: when the callback refuses a session with
 *     `SESSION_REVOKED` or `SESSION_EXPIRED` it also asks for the notice cookie, and still
 *     throws the same code, even if the cookie cannot be set. Other refusals set nothing.
 */

const mockSchedule = jest.fn();
const mockMarkEnded = jest.fn();
jest.mock('@/lib/security/sign-in-alerts', () => ({
  __esModule: true,
  SESSION_ENDED_COOKIE: 'dt-session-ended',
  scheduleSignInAlert: (...a: unknown[]) => mockSchedule(...a),
  describeDevice: (userAgent: string | null) => `label:${userAgent}`,
  markSessionEnded: (...a: unknown[]) => mockMarkEnded(...a),
}));

const mockGetSessionState = jest.fn();
const mockGetDeviceSessionState = jest.fn();
const mockStartSession = jest.fn();
const mockEnforceDeviceCap = jest.fn();
const mockEndSession = jest.fn();
jest.mock('@/lib/auth/user-active', () => ({
  ...jest.requireActual('@/lib/auth/user-active'),
  getSessionState: (...a: unknown[]) => mockGetSessionState(...a),
  getDeviceSessionState: (...a: unknown[]) => mockGetDeviceSessionState(...a),
  startSession: (...a: unknown[]) => mockStartSession(...a),
  enforceDeviceCap: (...a: unknown[]) => mockEnforceDeviceCap(...a),
  endSession: (...a: unknown[]) => mockEndSession(...a),
}));

const mockUserFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
  },
}));

jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: jest.fn(),
  default: (options: { id: string }) => ({ id: options.id, options }),
  decode: jest.fn(),
}));
jest.mock('next/headers', () => ({
  __esModule: true,
  headers: jest.fn(),
  cookies: jest.fn(),
}));

import { authOptions } from '@/lib/auth/auth-options';

const ACTIVE_STATE = {
  isActive: true,
  deletedAt: null,
  sessionVersion: 0,
  role: 'USER',
  tier: 'FREE',
  twoFactorEnabled: false,
};

async function runJwt(
  token: Record<string, unknown>,
  extra: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const callback = authOptions.callbacks?.jwt;
  if (!callback) throw new Error('jwt callback missing');
  return (await callback({
    token,
    trigger: undefined,
    ...extra,
  } as never)) as never;
}

const readToken = (extra: Record<string, unknown> = {}) => ({
  id: 'user-1',
  email: 'alice@example.com',
  role: 'USER',
  tier: 'FREE',
  isAffiliate: false,
  sessionVersion: 0,
  ...extra,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockSchedule.mockResolvedValue(undefined);
  mockMarkEnded.mockResolvedValue(undefined);
  mockGetSessionState.mockResolvedValue(ACTIVE_STATE);
  mockGetDeviceSessionState.mockResolvedValue({ isActive: true });
  mockStartSession.mockResolvedValue('sid-1');
  mockEnforceDeviceCap.mockResolvedValue([]);
  mockEndSession.mockResolvedValue(undefined);
  mockUserFindUnique.mockResolvedValue({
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
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the sign-in alert', () => {
  it('is scheduled once at a sign-in, for the account and the provider', async () => {
    const token = await runJwt(
      {},
      { user: { id: 'user-1' }, account: { provider: 'google' } }
    );

    expect(token.id).toBe('user-1');
    expect(mockSchedule).toHaveBeenCalledTimes(1);
    expect(mockSchedule).toHaveBeenCalledWith('user-1', 'google', {
      signedOutDevices: [],
    });
  });

  it('names the credentials provider when there is no OAuth account', async () => {
    await runJwt({}, { user: { id: 'user-1' } });
    expect(mockSchedule).toHaveBeenCalledWith('user-1', 'credentials', {
      signedOutDevices: [],
    });
  });

  it('is not scheduled for a sign-in that was refused', async () => {
    mockUserFindUnique.mockRejectedValue(new Error('db down'));

    await expect(runJwt({}, { user: { id: 'user-1' } })).rejects.toThrow();
    expect(mockSchedule).not.toHaveBeenCalled();
  });

  it('is not raised by an ordinary session read', async () => {
    await runJwt(readToken({ sid: 'sid-1' }));
    expect(mockSchedule).not.toHaveBeenCalled();
  });

  it('a failure to schedule does not fail the sign-in', async () => {
    mockSchedule.mockRejectedValue(new Error('after is not available'));

    const token = await runJwt({}, { user: { id: 'user-1' } });

    expect(token.id).toBe('user-1');
    expect(token.sid).toBe('sid-1');
  });

  it('a synchronous throw while scheduling does not fail the sign-in either', async () => {
    mockSchedule.mockImplementation(() => {
      throw new Error('boom');
    });

    const token = await runJwt({}, { user: { id: 'user-1' } });

    expect(token.id).toBe('user-1');
  });
});

describe('the "you were signed out" cookie', () => {
  it('is requested when the account version moved on (SESSION_REVOKED)', async () => {
    mockGetSessionState.mockResolvedValue({
      ...ACTIVE_STATE,
      sessionVersion: 3,
    });

    await expect(runJwt(readToken())).rejects.toThrow('SESSION_REVOKED');
    expect(mockMarkEnded).toHaveBeenCalledTimes(1);
  });

  it('is requested when this device was signed out (SESSION_REVOKED)', async () => {
    mockGetDeviceSessionState.mockResolvedValue({ isActive: false });

    await expect(runJwt(readToken({ sid: 'sid-1' }))).rejects.toThrow(
      'SESSION_REVOKED'
    );
    expect(mockMarkEnded).toHaveBeenCalledTimes(1);
  });

  it('is requested when an admin session ran out (SESSION_EXPIRED)', async () => {
    mockGetSessionState.mockResolvedValue({ ...ACTIVE_STATE, role: 'ADMIN' });

    await expect(
      runJwt(readToken({ role: 'ADMIN', authTime: 1 }))
    ).rejects.toThrow('SESSION_EXPIRED');
    expect(mockMarkEnded).toHaveBeenCalledTimes(1);
  });

  it('is requested for a token that names no account', async () => {
    await expect(runJwt({})).rejects.toThrow('SESSION_REVOKED');
    expect(mockMarkEnded).toHaveBeenCalledTimes(1);
  });

  it('is not requested for a deactivated account (it has its own message)', async () => {
    mockGetSessionState.mockResolvedValue({ ...ACTIVE_STATE, isActive: false });

    await expect(runJwt(readToken())).rejects.toThrow();
    expect(mockMarkEnded).not.toHaveBeenCalled();
  });

  it('is not requested for a session that is fine', async () => {
    await runJwt(readToken({ sid: 'sid-1' }));
    expect(mockMarkEnded).not.toHaveBeenCalled();
  });

  it('is not requested at a sign-in', async () => {
    await runJwt({}, { user: { id: 'user-1' } });
    expect(mockMarkEnded).not.toHaveBeenCalled();
  });

  it('never changes the refusal: the same code is thrown when the cookie fails', async () => {
    mockGetSessionState.mockResolvedValue({
      ...ACTIVE_STATE,
      sessionVersion: 3,
    });
    mockMarkEnded.mockRejectedValue(new Error('cookies are read-only here'));

    await expect(runJwt(readToken())).rejects.toThrow('SESSION_REVOKED');
  });

  it('never changes the refusal: a synchronous throw changes nothing either', async () => {
    mockGetSessionState.mockResolvedValue({
      ...ACTIVE_STATE,
      sessionVersion: 3,
    });
    mockMarkEnded.mockImplementation(() => {
      throw new Error('boom');
    });

    await expect(runJwt(readToken())).rejects.toThrow('SESSION_REVOKED');
  });
});

describe('the two-device limit at a sign-in (WS-22)', () => {
  it('applies the limit to the row this sign-in started', async () => {
    await runJwt({}, { user: { id: 'user-1' } });

    expect(mockEnforceDeviceCap).toHaveBeenCalledTimes(1);
    expect(mockEnforceDeviceCap).toHaveBeenCalledWith('user-1', 'sid-1');
    expect(mockStartSession.mock.invocationCallOrder[0]!).toBeLessThan(
      mockEnforceDeviceCap.mock.invocationCallOrder[0]!
    );
  });

  it('hands the signed-out devices to the alert, each as a readable name', async () => {
    mockEnforceDeviceCap.mockResolvedValue([
      { id: 'old-1', userAgent: 'ua-1' },
      { id: 'old-2', userAgent: null },
    ]);

    await runJwt({}, { user: { id: 'user-1' } });

    expect(mockSchedule).toHaveBeenCalledWith('user-1', 'credentials', {
      signedOutDevices: ['label:ua-1', 'label:null'],
    });
  });

  it('refuses the sign-in when the limit fails: the new row is ended, no alert', async () => {
    mockEnforceDeviceCap.mockRejectedValue(new Error('db down'));

    await expect(runJwt({}, { user: { id: 'user-1' } })).rejects.toThrow(
      'SIGN_IN_FAILED'
    );

    expect(mockEndSession).toHaveBeenCalledWith('sid-1', 'user-1');
    expect(mockSchedule).not.toHaveBeenCalled();
  });

  it('refuses the sign-in when the row fails: no limit is applied, nothing to end', async () => {
    mockStartSession.mockRejectedValue(new Error('db down'));

    await expect(runJwt({}, { user: { id: 'user-1' } })).rejects.toThrow(
      'SIGN_IN_FAILED'
    );

    expect(mockEnforceDeviceCap).not.toHaveBeenCalled();
    expect(mockEndSession).not.toHaveBeenCalled();
    expect(mockSchedule).not.toHaveBeenCalled();
  });

  it('a failing cleanup still ends in SIGN_IN_FAILED', async () => {
    mockEnforceDeviceCap.mockRejectedValue(new Error('db down'));
    mockEndSession.mockRejectedValue(new Error('db still down'));

    await expect(runJwt({}, { user: { id: 'user-1' } })).rejects.toThrow(
      'SIGN_IN_FAILED'
    );
  });

  it('is not applied by an ordinary session read', async () => {
    await runJwt(readToken({ sid: 'sid-1' }));

    expect(mockEnforceDeviceCap).not.toHaveBeenCalled();
  });
});
