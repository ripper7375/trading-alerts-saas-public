/**
 * @jest-environment node
 */
const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

const mockCheckRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockCheckRateLimit(...a),
}));

const mockEnabled = jest.fn();
const mockRead = jest.fn();
jest.mock('@/lib/billing/pro-countdown/read', () => ({
  isProCountdownEnabled: () => mockEnabled(),
  readProCountdownSnapshot: (...a: unknown[]) => mockRead(...a),
  PRO_COUNTDOWN_RATE_LIMIT: {
    limit: 30,
    windowSeconds: 60,
    prefix: 'ratelimit:pro-countdown',
  },
}));

import { GET } from '@/app/api/usage/pro-countdown/route';

const SNAPSHOT = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockEnabled.mockReturnValue(true);
  mockGetServerSession.mockResolvedValue({ user: { id: 'u1' } });
  mockCheckRateLimit.mockResolvedValue({
    success: true,
    limit: 30,
    remaining: 29,
    reset: 0,
  });
  mockRead.mockResolvedValue(SNAPSHOT);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('GET /api/usage/pro-countdown', () => {
  it('answers 200 with the snapshot', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual(SNAPSHOT);
    expect(mockRead).toHaveBeenCalledWith('u1');
  });

  it('throttles per user with the 30 per minute configuration', async () => {
    const res = await GET();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(mockCheckRateLimit).toHaveBeenCalledWith('u1', {
      limit: 30,
      windowSeconds: 60,
      prefix: 'ratelimit:pro-countdown',
    });
  });

  it('answers 401 without a session and never reads', async () => {
    mockGetServerSession.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ code: 'UNAUTHORIZED' });
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('answers 503 DISABLED when the kill switch is off and never reads', async () => {
    mockEnabled.mockReturnValue(false);
    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ code: 'DISABLED' });
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('answers 429 with Retry-After from the window reset', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-21T05:44:18Z'));
    const nowSeconds = Math.floor(Date.now() / 1000);
    mockCheckRateLimit.mockResolvedValue({
      success: false,
      limit: 30,
      remaining: 0,
      reset: nowSeconds + 42,
    });
    const res = await GET();
    expect(res.status).toBe(429);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('retry-after')).toBe('42');
    expect(await res.json()).toEqual({ code: 'RATE_LIMITED' });
    expect(mockRead).not.toHaveBeenCalled();

    mockCheckRateLimit.mockResolvedValue({
      success: false,
      limit: 30,
      remaining: 0,
      reset: nowSeconds - 5,
    });
    const late = await GET();
    expect(late.headers.get('retry-after')).toBe('1');
  });

  it('fails open when the limiter throws', async () => {
    mockCheckRateLimit.mockRejectedValue(new Error('redis down'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('answers 500 SNAPSHOT_FAILED without internals', async () => {
    mockRead.mockRejectedValue(new Error('db secret'));
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['code']);
    expect(body.code).toBe('SNAPSHOT_FAILED');
    expect(JSON.stringify(body)).not.toContain('db secret');
    error.mockRestore();
  });
});
